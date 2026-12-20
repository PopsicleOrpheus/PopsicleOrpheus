//! Popsicle is light by default, whatever macOS is: "Light" is the default
//! theme. Installs left on "System" while Popsicle was being built (it was
//! the default before) go to "Light" once, at startup. A theme picked after
//! that stays (Settings → Appearance).

use log::{info, warn};
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

use crate::settings::{self, Theme};

const STORE_FILE: &str = "popsicle.json";
/// Set once this install has been put on "Light".
const SWITCHED_KEY: &str = "themeLightByDefault";

/// At startup, before the windows read the theme.
pub fn light_once(app: &AppHandle) {
    let store = match app.store(STORE_FILE) {
        Ok(store) => store,
        Err(e) => {
            warn!("Popsicle: can't open {STORE_FILE}: {e}");
            return;
        }
    };
    if store.get(SWITCHED_KEY).and_then(|v| v.as_bool()) == Some(true) {
        return;
    }
    let mut settings = settings::get_settings(app);
    if settings.theme == Theme::System {
        settings.theme = Theme::Light;
        settings::write_settings(app, settings);
        info!("Popsicle: theme set to light");
    }
    store.set(SWITCHED_KEY, true);
    if let Err(e) = store.save() {
        warn!("Popsicle: failed to save {STORE_FILE}: {e}");
    }
}
