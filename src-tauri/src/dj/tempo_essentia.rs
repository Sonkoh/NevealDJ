use essentia_sys::ffi;
use std::sync::{Mutex, Once, OnceLock};

pub struct EssentiaTempoEstimate {
    pub bpm: f64,
    pub confidence: Option<f64>,
}

static ESSENTIA_INIT: Once = Once::new();
static ESSENTIA_ANALYSIS_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn initialize_essentia() {
    ESSENTIA_INIT.call_once(ffi::init_essentia);
}

pub fn analyze_tempo_with_essentia(
    mono_samples: &[f32],
    sample_rate: u32,
) -> Result<EssentiaTempoEstimate, String> {
    if mono_samples.is_empty() || sample_rate == 0 {
        return Ok(EssentiaTempoEstimate {
            bpm: 0.0,
            confidence: None,
        });
    }

    initialize_essentia();
    let lock = ESSENTIA_ANALYSIS_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock
        .lock()
        .map_err(|_| "No se pudo bloquear el analisis de Essentia".to_string())?;

    let mut algorithm = ffi::create_algorithm_bridge("RhythmExtractor2013")
        .map_err(|err| format!("Essentia RhythmExtractor2013 no disponible: {}", err))?;

    let mut params = ffi::create_parameter_map_bridge();
    {
        let mut params_pin = params.pin_mut();
        params_pin
            .add(
                "method",
                ffi::create_data_container_from_string("multifeature"),
            )
            .map_err(|err| format!("Essentia configure method fallo: {}", err))?;
        params_pin
            .add(
                "sampleRate",
                ffi::create_data_container_from_float(sample_rate as f32),
            )
            .map_err(|err| format!("Essentia configure sampleRate fallo: {}", err))?;
    }

    {
        let mut algo_pin = algorithm.pin_mut();
        algo_pin
            .configure(params)
            .map_err(|err| format!("Essentia configure fallo: {}", err))?;
        algo_pin
            .set_input(
                "signal",
                ffi::create_data_container_from_vector_float(mono_samples),
            )
            .map_err(|err| format!("Essentia input signal fallo: {}", err))?;
        algo_pin
            .setup_output("bpm", ffi::DataType::Float)
            .map_err(|err| format!("Essentia output bpm fallo: {}", err))?;
        let _ = algo_pin.setup_output("confidence", ffi::DataType::Float);
        algo_pin
            .compute()
            .map_err(|err| format!("Essentia compute fallo: {}", err))?;
    }

    let bpm_container = algorithm
        .get_output("bpm")
        .map_err(|err| format!("Essentia lectura bpm fallo: {}", err))?;
    let bpm = bpm_container
        .get_float()
        .map_err(|err| format!("Essentia conversion bpm fallo: {}", err))? as f64;

    let confidence = algorithm
        .get_output("confidence")
        .ok()
        .and_then(|container| container.get_float().ok())
        .map(|value| value as f64);

    Ok(EssentiaTempoEstimate { bpm, confidence })
}
