//! Whether this copy of the app can update itself in place.
//!
//! The updater installs the same kind of package the app came from: MSI or
//! NSIS on Windows, AppImage / .deb / .rpm on Linux (.deb and .rpm through a
//! graphical `pkexec` prompt). A binary built from source (the Arch
//! PKGBUILD, `tauri dev`) has no bundle marker; the updater would treat it
//! as an AppImage and try to overwrite it, so those builds must update
//! through their package manager instead.

use serde::Serialize;
use tauri::utils::config::BundleType;
use tauri::utils::platform::bundle_type;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSupport {
    pub supported: bool,
    /// Shown instead of the update button when not supported.
    pub reason: Option<String>,
}

fn on_path(program: &str) -> bool {
    std::env::var_os("PATH")
        .map(|paths| std::env::split_paths(&paths).any(|dir| dir.join(program).is_file()))
        .unwrap_or(false)
}

pub fn support_for(
    bundle: Option<BundleType>,
    debug_build: bool,
    has_pkexec: bool,
) -> UpdateSupport {
    let no = |reason: &str| UpdateSupport {
        supported: false,
        reason: Some(reason.to_string()),
    };
    match bundle {
        Some(BundleType::Deb | BundleType::Rpm) if !has_pkexec => no(
            "Updating needs pkexec (polkit) to install the new package. Install polkit or update with apt / dnf.",
        ),
        Some(
            BundleType::Msi
            | BundleType::Nsis
            | BundleType::AppImage
            | BundleType::Deb
            | BundleType::Rpm
            | BundleType::App,
        ) => UpdateSupport {
            supported: true,
            reason: None,
        },
        _ if debug_build => no("Development build: in-app updates are disabled."),
        _ => no(
            "This copy was built from source or installed by your package manager \
             (e.g. the Arch PKGBUILD). Update it the same way you installed it.",
        ),
    }
}

#[tauri::command]
pub fn update_support() -> UpdateSupport {
    support_for(bundle_type(), cfg!(debug_assertions), on_path("pkexec"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installer_builds_can_update() {
        for bundle in [BundleType::Msi, BundleType::Nsis, BundleType::AppImage] {
            assert!(support_for(Some(bundle), false, false).supported);
        }
        assert!(support_for(Some(BundleType::Deb), false, true).supported);
    }

    #[test]
    fn deb_and_rpm_need_pkexec() {
        let s = support_for(Some(BundleType::Rpm), false, false);
        assert!(!s.supported);
        assert!(s.reason.unwrap().contains("pkexec"));
    }

    #[test]
    fn source_and_dev_builds_never_self_update() {
        assert!(!support_for(None, false, true).supported);
        assert!(support_for(None, true, true)
            .reason
            .unwrap()
            .starts_with("Development build"));
        assert!(!support_for(Some(BundleType::Pacman), false, true).supported);
    }
}
