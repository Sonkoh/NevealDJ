//! Short busy waits (DMX break / MAB timing) and a drift-free ticker.
//! Frame cadence uses plain `thread::sleep`, which on Windows 10+ is backed by a high-resolution
//! waitable timer (sub-ms precision) since Rust 1.75.

use std::time::{Duration, Instant};

/// Busy-waits until `deadline` (only for short, timing-critical gaps such as DMX break / MAB).
pub fn spin_until(deadline: Instant) {
    while Instant::now() < deadline {
        std::hint::spin_loop();
    }
}

pub fn spin_for(d: Duration) {
    spin_until(Instant::now() + d);
}

/// Fixed-rate schedule based on absolute deadlines (`start + n * period`), so the average rate does not
/// drift with processing time or sleep jitter. If we fall behind by more than one period (e.g. a slow
/// serial write) the schedule is re-anchored instead of bursting to catch up.
pub struct Ticker {
    period: Duration,
    next: Instant,
}

impl Ticker {
    pub fn new(rate_hz: u32) -> Self {
        let period = period_for(rate_hz);
        Ticker { period, next: Instant::now() + period }
    }

    pub fn set_rate(&mut self, rate_hz: u32) {
        let p = period_for(rate_hz);
        if p != self.period {
            self.period = p;
            self.next = Instant::now() + p;
        }
    }

    /// The next deadline.
    pub fn deadline(&self) -> Instant {
        self.next
    }

    /// Advances to the following deadline (call after the deadline has been reached).
    pub fn advance(&mut self) {
        self.next += self.period;
        let now = Instant::now();
        if now > self.next + self.period {
            self.next = now + self.period;
        }
        // slightly late (now > next): send right away and keep the phase
    }

    /// Restart the schedule from now (e.g. after an immediate out-of-schedule send).
    pub fn reset(&mut self) {
        self.next = Instant::now() + self.period;
    }
}

pub fn clamp_rate(rate_hz: u32) -> u32 {
    rate_hz.clamp(1, 44)
}

fn period_for(rate_hz: u32) -> Duration {
    Duration::from_nanos(1_000_000_000 / clamp_rate(rate_hz) as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticker_is_drift_free() {
        let mut t = Ticker::new(40);
        let start = t.deadline();
        for _ in 0..10 {
            t.advance();
        }
        assert_eq!(t.deadline() - start, Duration::from_millis(250));
    }

    #[test]
    fn rate_is_clamped() {
        assert_eq!(clamp_rate(0), 1);
        assert_eq!(clamp_rate(100), 44);
        assert_eq!(period_for(40), Duration::from_millis(25));
    }

    #[test]
    fn spin_waits() {
        let t = Instant::now();
        spin_for(Duration::from_micros(200));
        assert!(t.elapsed() >= Duration::from_micros(200));
    }
}
