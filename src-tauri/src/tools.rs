//! Toolbox (工具箱): small single-purpose utilities migrated from Muse — text
//! case / diff / stats, BibTeX + format converters, paper palettes, LaTeX → PNG,
//! a LaTeX/Markdown table builder, AI background removal, a print-command helper
//! and a QR code generator / reader.
//!
//! Almost all of the work happens in the webview. The backend only gives the
//! tools a sandboxed corner of the data folder to keep their history in, renders
//! PDF pages for the print preview (bundled PDFium), and serves locally stored
//! background-removal model weights to the web worker over a custom scheme.
//!
//! Layout under the user's data folder — the history files keep Muse's names and
//! `{ version, records }` shape, so a Muse `tools_history/` folder can be copied
//! straight into `tools/history/`:
//!
//! ```text
//! tools/
//!   history/
//!     text_converter_history.json     { version: 1, records: [ … ] }
//!     …
//!     removebg_history/index.json     + originals/ processed/
//!     qrcode_history/index.json       + images/
//!   models/
//!     remove_bg/resources.json        + model chunks (optional, else CDN)
//! ```

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use std::{
    fs,
    io::ErrorKind,
    path::{Component, Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{
    AppHandle, UriSchemeContext, UriSchemeResponder, Wry,
    http::{Request as HttpRequest, Response as HttpResponse, StatusCode},
    ipc::{InvokeBody, Request, Response},
};

use crate::{pdf, storage};

const TOOLS_DIR: &str = "tools";
const MODELS_DIR: &str = "models/remove_bg";
const PATH_HEADER: &str = "x-nomi-tools-path";
/// Upper bound for files the print helper previews (images / text). PDFs are
/// rendered page-by-page in Rust and never cross IPC whole.
const MAX_PREVIEW_BYTES: u64 = 64 * 1024 * 1024;
/// The custom scheme the background-removal worker fetches model chunks from.
pub const MODEL_PROTOCOL: &str = "nomitools";

fn tools_root(app: &AppHandle) -> Result<PathBuf, String> {
    let root = storage::current_root(app)?.join(TOOLS_DIR);
    fs::create_dir_all(&root).map_err(|error| format!("无法创建工具箱文件夹：{error}"))?;
    Ok(root)
}

/// Join a frontend-supplied relative path onto `base`, refusing anything that
/// could escape it (absolute paths, `..`, drive prefixes, empty paths).
fn resolve(base: &Path, relative: &str) -> Result<PathBuf, String> {
    let relative = relative.trim();
    if relative.is_empty() {
        return Err("路径为空。".into());
    }
    let mut path = base.to_path_buf();
    for component in Path::new(relative).components() {
        match component {
            Component::Normal(part) => path.push(part),
            _ => return Err(format!("不允许的路径：{relative}")),
        }
    }
    Ok(path)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("无法创建文件夹：{error}"))?;
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let temp = path.with_extension(format!("tmp-{stamp}"));
    fs::write(&temp, bytes).map_err(|error| format!("无法写入 {}：{error}", path.display()))?;
    fs::rename(&temp, path).map_err(|error| {
        let _ = fs::remove_file(&temp);
        format!("无法保存 {}：{error}", path.display())
    })
}

fn header_value(request: &Request<'_>, name: &str) -> Result<String, String> {
    let encoded = request
        .headers()
        .get(name)
        .ok_or_else(|| "请求缺少路径信息。".to_string())?
        .to_str()
        .map_err(|_| "请求路径信息无效。".to_string())?;
    let bytes = URL_SAFE_NO_PAD
        .decode(encoded)
        .map_err(|_| "请求路径信息无法解码。".to_string())?;
    String::from_utf8(bytes).map_err(|_| "请求路径信息不是 UTF-8。".to_string())
}

fn raw_body<'a>(request: &'a Request<'_>) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) if !bytes.is_empty() => Ok(bytes.as_slice()),
        InvokeBody::Raw(_) => Err("文件内容为空。".into()),
        InvokeBody::Json(_) => Err("文件必须以二进制方式传输。".into()),
    }
}

// ── Toolbox storage (history files + images) ─────────────────────────────────

/// Read a UTF-8 file under `tools/`. A missing file is `None`, not an error.
#[tauri::command]
pub fn tools_read_text(app: AppHandle, path: String) -> Result<Option<String>, String> {
    let file = resolve(&tools_root(&app)?, &path)?;
    match fs::read_to_string(&file) {
        Ok(content) => Ok(Some(content)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("无法读取 {}：{error}", file.display())),
    }
}

#[tauri::command]
pub fn tools_write_text(app: AppHandle, path: String, content: String) -> Result<(), String> {
    let file = resolve(&tools_root(&app)?, &path)?;
    write_atomic(&file, content.as_bytes())
}

/// Read a binary file under `tools/` (history images) as a raw IPC response.
#[tauri::command]
pub fn tools_read_bytes(app: AppHandle, path: String) -> Result<Response, String> {
    let file = resolve(&tools_root(&app)?, &path)?;
    fs::read(&file)
        .map(Response::new)
        .map_err(|error| format!("无法读取 {}：{error}", file.display()))
}

/// Write the raw request body to `tools/<path>`; the path travels in a header.
#[tauri::command]
pub fn tools_write_bytes(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let path = header_value(&request, PATH_HEADER)?;
    let file = resolve(&tools_root(&app)?, &path)?;
    write_atomic(&file, raw_body(&request)?)
}

/// Delete files under `tools/`. Already-missing files are fine.
#[tauri::command]
pub fn tools_remove(app: AppHandle, paths: Vec<String>) -> Result<(), String> {
    let root = tools_root(&app)?;
    for path in paths {
        let file = resolve(&root, &path)?;
        match fs::remove_file(&file) {
            Ok(()) => {}
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(format!("无法删除 {}：{error}", file.display())),
        }
    }
    Ok(())
}

/// Absolute path of a folder under `tools/` (created on demand), for "reveal".
#[tauri::command]
pub fn tools_dir_path(app: AppHandle, path: String) -> Result<String, String> {
    let dir = resolve(&tools_root(&app)?, &path)?;
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建 {}：{error}", dir.display()))?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Save bytes the user exported (PNG etc.) to the path they picked in the save
/// dialog. The destination is outside the data folder by design.
#[tauri::command]
pub fn tools_save_file(request: Request<'_>) -> Result<(), String> {
    let dest = PathBuf::from(header_value(&request, PATH_HEADER)?);
    if !dest.is_absolute() {
        return Err("保存位置无效。".into());
    }
    fs::write(&dest, raw_body(&request)?)
        .map_err(|error| format!("无法保存到 {}：{error}", dest.display()))
}

// ── Print helper: read the chosen document ───────────────────────────────────

/// Read a document the user picked in the print helper's open dialog.
#[tauri::command]
pub async fn tools_read_file(path: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = PathBuf::from(&path);
        let size = fs::metadata(&file)
            .map_err(|error| format!("无法读取 {path}：{error}"))?
            .len();
        if size > MAX_PREVIEW_BYTES {
            return Err("文件过大，无法预览（上限 64 MB）。".into());
        }
        fs::read(&file)
            .map(Response::new)
            .map_err(|error| format!("无法读取 {path}：{error}"))
    })
    .await
    .map_err(|error| format!("读取任务失败：{error}"))?
}

#[tauri::command]
pub async fn tools_pdf_page_count(path: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let count = pdf::page_count(Path::new(&path));
        if count == 0 {
            Err("无法读取这份 PDF 的页数。".to_string())
        } else {
            Ok(count)
        }
    })
    .await
    .map_err(|error| format!("读取 PDF 任务失败：{error}"))?
}

/// Render one 1-based PDF page to PNG for the print preview.
#[tauri::command]
pub async fn tools_pdf_render_page(path: String, page: u32, dpi: u32) -> Result<Response, String> {
    let dpi = dpi.clamp(36, 200);
    tauri::async_runtime::spawn_blocking(move || pdf::render_page_png(Path::new(&path), page, dpi))
        .await
        .map_err(|error| format!("渲染 PDF 任务失败：{error}"))?
        .map(Response::new)
}

// ── Background removal model weights ─────────────────────────────────────────

/// Whether the background-removal weights are stored locally (else the tool
/// falls back to the public CDN).
#[tauri::command]
pub fn tools_removebg_models_ready(app: AppHandle) -> Result<bool, String> {
    Ok(tools_root(&app)?
        .join(MODELS_DIR)
        .join("resources.json")
        .is_file())
}

fn model_response(status: StatusCode, content_type: &str, body: Vec<u8>) -> HttpResponse<Vec<u8>> {
    HttpResponse::builder()
        .status(status)
        .header("Content-Type", content_type)
        .header("Access-Control-Allow-Origin", "*")
        .body(body)
        .unwrap_or_else(|_| HttpResponse::new(Vec::new()))
}

/// Read one model file from `base` (the models folder) for the custom scheme:
/// its bytes and content type, or the HTTP status to answer with.
fn read_model_file(base: &Path, relative: &str) -> Result<(Vec<u8>, &'static str), StatusCode> {
    let file = resolve(base, relative).map_err(|_| StatusCode::FORBIDDEN)?;
    let bytes = fs::read(&file).map_err(|_| StatusCode::NOT_FOUND)?;
    let content_type = if relative.ends_with(".json") {
        "application/json"
    } else if relative.ends_with(".wasm") {
        "application/wasm"
    } else {
        "application/octet-stream"
    };
    Ok((bytes, content_type))
}

/// `nomitools://localhost/<file>` → `<data>/tools/models/remove_bg/<file>`.
/// Read-only, confined to the models folder, and read off the main thread.
pub fn serve_model_protocol(
    context: UriSchemeContext<'_, Wry>,
    request: HttpRequest<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = context.app_handle().clone();
    let relative = request.uri().path().trim_start_matches('/').to_string();
    std::thread::spawn(move || {
        let response = storage::current_root(&app)
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)
            .and_then(|root| read_model_file(&root.join(TOOLS_DIR).join(MODELS_DIR), &relative))
            .map(|(bytes, content_type)| model_response(StatusCode::OK, content_type, bytes))
            .unwrap_or_else(|status| model_response(status, "text/plain", Vec::new()));
        responder.respond(response);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::ipc::{InvokeResponseBody, IpcResponse};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nomi-tools-{name}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn response_bytes(response: Response) -> Vec<u8> {
        match response.body().unwrap() {
            InvokeResponseBody::Raw(bytes) => bytes,
            InvokeResponseBody::Json(_) => panic!("expected a raw byte response"),
        }
    }

    fn run<F: std::future::Future>(future: F) -> F::Output {
        tauri::async_runtime::block_on(future)
    }

    /// Width from a PNG's IHDR chunk.
    fn png_width(png: &[u8]) -> u32 {
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n", "not a PNG");
        u32::from_be_bytes(png[16..20].try_into().unwrap())
    }

    /// A blank US-Letter PDF with `pages` pages.
    fn write_blank_pdf(path: &Path, pages: usize) {
        use lopdf::{Document, Object, Stream, dictionary};
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let kids: Vec<Object> = (0..pages)
            .map(|_| {
                let content = doc.add_object(Stream::new(dictionary! {}, Vec::new()));
                doc.add_object(dictionary! {
                    "Type" => "Page", "Parent" => pages_id, "Contents" => content,
                })
                .into()
            })
            .collect();
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => kids,
                "Count" => pages as i64,
                "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            }),
        );
        let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog);
        doc.save(path).unwrap();
    }

    #[test]
    fn resolve_keeps_paths_inside_the_toolbox() {
        let base = Path::new("/data/tools");
        assert_eq!(
            resolve(base, "history/removebg_history/index.json").unwrap(),
            base.join("history/removebg_history/index.json")
        );
        for escape in [
            "",
            "  ",
            "../secrets",
            "history/../../x",
            "/etc/passwd",
            "./a",
        ] {
            assert!(
                resolve(base, escape).is_err(),
                "{escape:?} should be refused"
            );
        }
    }

    #[test]
    fn write_atomic_replaces_the_file_and_leaves_no_temp_files() {
        let dir = temp_dir("atomic");
        let file = dir.join("history").join("text_converter_history.json");
        write_atomic(&file, b"first").unwrap();
        write_atomic(&file, b"second").unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"second");
        let names: Vec<_> = fs::read_dir(file.parent().unwrap())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, ["text_converter_history.json"]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn pdf_preview_counts_pages_and_renders_one_based_pages() {
        let dir = temp_dir("pdf");
        let pdf = dir.join("handout.pdf");
        write_blank_pdf(&pdf, 2);
        let path = pdf.to_string_lossy().to_string();

        assert_eq!(run(tools_pdf_page_count(path.clone())).unwrap(), 2);
        // Letter is 612pt wide; 72 dpi renders it 1:1.
        let first = response_bytes(run(tools_pdf_render_page(path.clone(), 1, 72)).unwrap());
        assert_eq!(png_width(&first), 612);
        let last = response_bytes(run(tools_pdf_render_page(path.clone(), 2, 72)).unwrap());
        assert_eq!(png_width(&last), 612);
        // DPI is clamped to 200, so an absurd request can't render a giant bitmap.
        let clamped = response_bytes(run(tools_pdf_render_page(path.clone(), 1, 5000)).unwrap());
        assert_eq!(png_width(&clamped), 1700);

        assert!(run(tools_pdf_render_page(path.clone(), 0, 72)).is_err());
        assert!(run(tools_pdf_render_page(path.clone(), 3, 72)).is_err());
        let missing = dir.join("missing.pdf").to_string_lossy().to_string();
        assert!(run(tools_pdf_page_count(missing)).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn print_helper_reads_picked_files_and_reports_missing_ones() {
        let dir = temp_dir("read");
        let file = dir.join("notes.txt");
        fs::write(&file, "Hello printer").unwrap();
        let bytes =
            response_bytes(run(tools_read_file(file.to_string_lossy().to_string())).unwrap());
        assert_eq!(bytes, b"Hello printer");
        let missing = dir.join("gone.txt").to_string_lossy().to_string();
        assert!(run(tools_read_file(missing)).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn model_files_are_served_from_the_models_folder_only() {
        let dir = temp_dir("models");
        let base = dir.join("models").join("remove_bg");
        fs::create_dir_all(&base).unwrap();
        fs::write(base.join("resources.json"), "{}").unwrap();
        fs::write(base.join("0a1b2c"), [1, 2, 3]).unwrap();
        fs::write(dir.join("private.json"), "secret").unwrap();

        assert_eq!(
            read_model_file(&base, "resources.json").unwrap(),
            (b"{}".to_vec(), "application/json")
        );
        assert_eq!(
            read_model_file(&base, "0a1b2c").unwrap(),
            (vec![1, 2, 3], "application/octet-stream")
        );
        assert_eq!(
            read_model_file(&base, "missing").unwrap_err(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            read_model_file(&base, "../../private.json").unwrap_err(),
            StatusCode::FORBIDDEN
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
