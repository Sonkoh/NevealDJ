use std::path::PathBuf;

pub fn init() -> anyhow::Result<()> {
    let _ = ensure_scenes_dir()?;
    Ok(())
}

pub fn scenes_dir() -> anyhow::Result<PathBuf> {
    ensure_scenes_dir()
}

fn ensure_scenes_dir() -> anyhow::Result<PathBuf> {
    let base = dirs::data_dir().ok_or_else(|| anyhow::anyhow!("No data dir available"))?;
    let dir = base.join("NevealDJ").join("lighting_scenes");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}
