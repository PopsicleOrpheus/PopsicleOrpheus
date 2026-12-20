//! The Dock icon follows the look chosen in Settings → Appearance. The page
//! draws the icon and sends it as a PNG; an empty one goes back to the
//! bundle's icon (the default look). Only while Popsicle runs: Finder keeps
//! showing the bundle's.

use tauri::AppHandle;

#[tauri::command]
#[specta::specta]
pub fn popsicle_set_app_icon(app: AppHandle, png: Vec<u8>) {
    #[cfg(target_os = "macos")]
    {
        let _ = app.run_on_main_thread(move || mac::set(&png));
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, png);
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::AllocAnyThread;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    pub(super) fn set(png: &[u8]) {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let app = NSApplication::sharedApplication(mtm);
        if png.is_empty() {
            // SAFETY: setting the application icon on the main thread.
            unsafe { app.setApplicationIconImage(None) };
            return;
        }
        let data = NSData::with_bytes(png);
        let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) else {
            log::warn!("Popsicle: the Dock icon PNG didn't load");
            return;
        };
        // SAFETY: as above.
        unsafe { app.setApplicationIconImage(Some(&image)) };
    }
}
