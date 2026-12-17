use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};

use anyhow::{Context, Result};
use sha2::{Digest, Sha256};
use tokio::fs;
use waifu_shared::NodeSkillSync;

use super::registry;

#[derive(Debug)]
pub struct InvalidPath(String);

impl std::fmt::Display for InvalidPath {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "invalid skill path: {:?}", self.0)
    }
}

impl std::error::Error for InvalidPath {}

fn normal_component(part: &str) -> bool {
    !part.contains(['/', '\\'])
        && !matches!(part.as_bytes(), [drive, b':', ..] if drive.is_ascii_alphabetic())
        && matches!(
            Path::new(part).components().next(),
            Some(Component::Normal(_))
        )
}

fn validate_skill_id(id: &str) -> Result<()> {
    anyhow::ensure!(normal_component(id), InvalidPath(id.into()));
    Ok(())
}

fn validate_file_path(path: &str) -> Result<()> {
    anyhow::ensure!(
        path.split('/').all(normal_component),
        InvalidPath(path.into())
    );
    Ok(())
}

pub async fn perform_remove(skill_id: &str) -> Result<()> {
    validate_skill_id(skill_id)?;
    fs::remove_dir_all(registry::skills_dir()?.join(skill_id)).await?;
    Ok(())
}

pub async fn perform_sync(msg: &NodeSkillSync, token: &str) -> Result<()> {
    validate_skill_id(&msg.skill_id)?;
    for file in &msg.files {
        validate_file_path(&file.path)?;
    }

    let skill_dir = registry::skills_dir()?.join(&msg.skill_id);
    fs::create_dir_all(&skill_dir).await?;

    let client = reqwest::Client::new();
    let mut synced_files: Vec<(String, String)> = Vec::new();

    for file_entry in &msg.files {
        let local_path = skill_dir.join(&file_entry.path);

        if local_sha256(&local_path).await?.as_deref() == Some(&file_entry.sha256) {
            log::debug!(
                "skill {}/{} up-to-date, skip",
                msg.skill_id,
                file_entry.path
            );
            synced_files.push((file_entry.path.clone(), file_entry.sha256.clone()));
            continue;
        }

        let url = format!(
            "{}/skills/{}/files/{}",
            msg.base_url.trim_end_matches('/'),
            msg.skill_id,
            file_entry.path
        );
        log::info!("downloading {url}");

        let mut request = client.get(&url);
        if !token.is_empty() {
            request = request.bearer_auth(token);
        }
        let bytes = request
            .send()
            .await
            .with_context(|| format!("GET {url}"))?
            .error_for_status()
            .with_context(|| format!("HTTP error for {url}"))?
            .bytes()
            .await
            .with_context(|| format!("reading body for {url}"))?;

        let actual = hex_sha256(&bytes);
        anyhow::ensure!(
            actual == file_entry.sha256,
            "checksum mismatch for {}: expected {} got {}",
            file_entry.path,
            file_entry.sha256,
            actual
        );

        if let Some(parent) = local_path.parent() {
            fs::create_dir_all(parent).await?;
        }
        fs::write(&local_path, &bytes)
            .await
            .with_context(|| format!("writing {}", local_path.display()))?;

        log::debug!("saved {}", local_path.display());
        synced_files.push((file_entry.path.clone(), file_entry.sha256.clone()));
    }

    remove_stale_files(&skill_dir, &synced_files).await?;
    registry::write_manifest(&skill_dir, &msg.skill_id, &msg.version, &synced_files).await
}

async fn remove_stale_files(skill_dir: &Path, files: &[(String, String)]) -> Result<()> {
    let mut keep = HashSet::from([skill_dir.join(".manifest.json")]);
    keep.extend(files.iter().map(|(path, _)| skill_dir.join(path)));
    prune_dir(skill_dir, &keep).await
}

async fn prune_dir(dir: &Path, keep: &HashSet<PathBuf>) -> Result<()> {
    let mut entries = fs::read_dir(dir).await?;
    while let Some(entry) = entries.next_entry().await? {
        let path = entry.path();
        if entry.file_type().await?.is_dir() {
            Box::pin(prune_dir(&path, keep)).await?;
            if fs::read_dir(&path).await?.next_entry().await?.is_none() {
                fs::remove_dir(path).await?;
            }
        } else if !keep.contains(&path) {
            fs::remove_file(path).await?;
        }
    }
    Ok(())
}

async fn local_sha256(path: &Path) -> Result<Option<String>> {
    match fs::read(path).await {
        Ok(data) => Ok(Some(hex_sha256(&data))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

fn hex_sha256(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    format!("{:x}", hasher.finalize())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skill_id_is_one_normal_component() {
        assert!(validate_skill_id("my-skill").is_ok());
        for id in ["", ".", "..", "/root", "a/b", r"a\b", "a/", "C:skill"] {
            assert!(
                validate_skill_id(id).unwrap_err().is::<InvalidPath>(),
                "{id:?}"
            );
        }
    }

    #[test]
    fn file_paths_are_relative_and_use_normal_components() {
        assert!(validate_file_path("run.py").is_ok());
        assert!(validate_file_path("scripts/lib/run.py").is_ok());
        for path in [
            "",
            "../x",
            "a/../x",
            "a/./x",
            "/absolute",
            "C:/x",
            r"C:\x",
            r"a\..\x",
        ] {
            assert!(
                validate_file_path(path).unwrap_err().is::<InvalidPath>(),
                "{path:?}"
            );
        }
    }

    #[tokio::test]
    async fn cleanup_keeps_listed_files_and_root_manifest() -> Result<()> {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(dir.join("scripts")).await?;
        fs::create_dir_all(dir.join("old/nested")).await?;
        for path in [
            ".manifest.json",
            "scripts/run.py",
            "scripts/old.py",
            "old/nested/file",
            "obsolete",
        ] {
            fs::write(dir.join(path), path).await?;
        }

        remove_stale_files(&dir, &[("scripts/run.py".into(), String::new())]).await?;

        assert_eq!(
            fs::read_to_string(dir.join(".manifest.json")).await?,
            ".manifest.json"
        );
        assert_eq!(
            fs::read_to_string(dir.join("scripts/run.py")).await?,
            "scripts/run.py"
        );
        for path in ["scripts/old.py", "old", "obsolete"] {
            assert!(!dir.join(path).try_exists()?);
        }
        fs::remove_dir_all(dir).await?;
        Ok(())
    }
}
