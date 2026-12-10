//! Wire formats for the supported DMX outputs (pure functions, unit tested).

pub const DMX_SLOTS: usize = 512;

// ---------------------------------------------------------------------------------------------
// Enttec DMX USB Pro (also DMXKing ultraDMX / clones)
// ---------------------------------------------------------------------------------------------

pub const ENTTEC_SOM: u8 = 0x7E;
pub const ENTTEC_EOM: u8 = 0xE7;
/// Get Widget Parameters request / reply.
pub const ENTTEC_LABEL_GET_PARAMS: u8 = 3;
/// Output Only Send DMX Packet request.
pub const ENTTEC_LABEL_SEND_DMX: u8 = 6;
/// Get Widget Serial Number request / reply.
pub const ENTTEC_LABEL_GET_SERIAL: u8 = 10;

/// Length of a full "send DMX" message: SOM + label + 2 len + start code + 512 + EOM.
pub const ENTTEC_DMX_MSG_LEN: usize = 5 + 1 + DMX_SLOTS;

/// Generic Enttec Pro message: `0x7E, label, len LSB, len MSB, payload.., 0xE7`.
pub fn enttec_message(label: u8, payload: &[u8]) -> Vec<u8> {
    let len = payload.len();
    let mut out = Vec::with_capacity(len + 5);
    out.push(ENTTEC_SOM);
    out.push(label);
    out.push((len & 0xFF) as u8);
    out.push(((len >> 8) & 0xFF) as u8);
    out.extend_from_slice(payload);
    out.push(ENTTEC_EOM);
    out
}

/// Writes a label 6 message (start code 0 + 512 slots) into `out` (no allocation).
pub fn enttec_dmx_into(out: &mut [u8; ENTTEC_DMX_MSG_LEN], data: &[u8; DMX_SLOTS]) {
    let len = DMX_SLOTS + 1; // 513 = start code + slots
    out[0] = ENTTEC_SOM;
    out[1] = ENTTEC_LABEL_SEND_DMX;
    out[2] = (len & 0xFF) as u8;
    out[3] = (len >> 8) as u8;
    out[4] = 0; // DMX start code
    out[5..5 + DMX_SLOTS].copy_from_slice(data);
    out[ENTTEC_DMX_MSG_LEN - 1] = ENTTEC_EOM;
}

/// Get Widget Parameters request (payload = user configuration size, 0).
pub fn enttec_get_params_request() -> Vec<u8> {
    enttec_message(ENTTEC_LABEL_GET_PARAMS, &[0, 0])
}

/// Get Widget Serial Number request.
pub fn enttec_get_serial_request() -> Vec<u8> {
    enttec_message(ENTTEC_LABEL_GET_SERIAL, &[])
}

/// Finds the first complete message with `label` in `buf`; returns its payload.
pub fn enttec_find_reply(buf: &[u8], label: u8) -> Option<&[u8]> {
    let mut i = 0;
    while i + 4 <= buf.len() {
        if buf[i] == ENTTEC_SOM {
            let l = buf[i + 1];
            let len = buf[i + 2] as usize | ((buf[i + 3] as usize) << 8);
            let end = i + 4 + len;
            if end < buf.len() && buf[end] == ENTTEC_EOM {
                if l == label {
                    return Some(&buf[i + 4..end]);
                }
                i = end + 1;
                continue;
            }
        }
        i += 1;
    }
    None
}

/// Decodes the label 10 reply (4 bytes, packed BCD, LSB first) into the printed serial number.
pub fn enttec_decode_serial(payload: &[u8]) -> Option<String> {
    if payload.len() < 4 {
        return None;
    }
    let mut s = String::with_capacity(8);
    for b in payload[..4].iter().rev() {
        s.push(char::from_digit(((b >> 4) & 0xF) as u32, 16)?);
        s.push(char::from_digit((b & 0xF) as u32, 16)?);
    }
    let trimmed = s.trim_start_matches('0');
    Some(if trimmed.is_empty() { "0".into() } else { trimmed.to_string() })
}

/// Decodes the label 3 reply: firmware version (LSB, MSB), break time, MAB time, refresh rate.
#[derive(Debug, Clone, PartialEq)]
pub struct EnttecParams {
    pub firmware: u16,
    pub break_us: f32,
    pub mab_us: f32,
    pub rate_hz: u8,
}

pub fn enttec_decode_params(payload: &[u8]) -> Option<EnttecParams> {
    if payload.len() < 5 {
        return None;
    }
    Some(EnttecParams {
        firmware: payload[0] as u16 | ((payload[1] as u16) << 8),
        break_us: payload[2] as f32 * 10.67,
        mab_us: payload[3] as f32 * 10.67,
        rate_hz: payload[4],
    })
}

// ---------------------------------------------------------------------------------------------
// Art-Net 4 ArtDmx
// ---------------------------------------------------------------------------------------------

pub const ARTNET_PORT: u16 = 6454;
pub const ARTNET_HEADER_LEN: usize = 18;
pub const ARTDMX_LEN: usize = ARTNET_HEADER_LEN + DMX_SLOTS;

/// Writes an ArtDmx packet. `port_address` is the 15-bit Net:SubNet:Universe address.
pub fn artdmx_into(out: &mut [u8; ARTDMX_LEN], sequence: u8, physical: u8, port_address: u16, data: &[u8; DMX_SLOTS]) {
    let pa = port_address & 0x7FFF;
    out[0..8].copy_from_slice(b"Art-Net\0");
    out[8] = 0x00; // OpCode 0x5000, little endian
    out[9] = 0x50;
    out[10] = 0; // ProtVerHi
    out[11] = 14; // ProtVerLo
    out[12] = sequence;
    out[13] = physical;
    out[14] = (pa & 0xFF) as u8; // SubUni
    out[15] = (pa >> 8) as u8; // Net
    out[16] = (DMX_SLOTS >> 8) as u8; // Length hi
    out[17] = (DMX_SLOTS & 0xFF) as u8; // Length lo
    out[ARTNET_HEADER_LEN..].copy_from_slice(data);
}

/// Art-Net sequence numbers run 1..=255 (0 disables re-ordering).
pub fn artnet_next_sequence(seq: u8) -> u8 {
    if seq == 255 { 1 } else { seq + 1 }
}

// ---------------------------------------------------------------------------------------------
// sACN / E1.31 data packet
// ---------------------------------------------------------------------------------------------

pub const SACN_PORT: u16 = 5568;
pub const SACN_PACKET_LEN: usize = 126 + DMX_SLOTS; // 638
pub const SACN_SOURCE_NAME: &str = "Neveal 2";
pub const SACN_DEFAULT_PRIORITY: u8 = 100;

const ACN_PACKET_ID: [u8; 12] = *b"ASC-E1.17\0\0\0";
const VECTOR_ROOT_E131_DATA: u32 = 0x0000_0004;
const VECTOR_E131_DATA_PACKET: u32 = 0x0000_0002;
const VECTOR_DMP_SET_PROPERTY: u8 = 0x02;

fn flags_len(len: usize) -> [u8; 2] {
    let v = 0x7000u16 | (len as u16 & 0x0FFF);
    v.to_be_bytes()
}

/// Writes the static parts of an E1.31 data packet (everything except sequence + data).
pub fn sacn_header_into(out: &mut [u8; SACN_PACKET_LEN], cid: &[u8; 16], source_name: &str, priority: u8, universe: u16) {
    out.fill(0);
    // Root layer
    out[0..2].copy_from_slice(&0x0010u16.to_be_bytes()); // preamble size
    out[2..4].copy_from_slice(&0x0000u16.to_be_bytes()); // postamble size
    out[4..16].copy_from_slice(&ACN_PACKET_ID);
    out[16..18].copy_from_slice(&flags_len(SACN_PACKET_LEN - 16));
    out[18..22].copy_from_slice(&VECTOR_ROOT_E131_DATA.to_be_bytes());
    out[22..38].copy_from_slice(cid);
    // Framing layer
    out[38..40].copy_from_slice(&flags_len(SACN_PACKET_LEN - 38));
    out[40..44].copy_from_slice(&VECTOR_E131_DATA_PACKET.to_be_bytes());
    let name = source_name.as_bytes();
    let n = name.len().min(63); // null terminated within 64 bytes
    out[44..44 + n].copy_from_slice(&name[..n]);
    out[108] = priority.min(200);
    out[109..111].copy_from_slice(&0u16.to_be_bytes()); // synchronization address
    out[111] = 0; // sequence
    out[112] = 0; // options
    out[113..115].copy_from_slice(&universe.to_be_bytes());
    // DMP layer
    out[115..117].copy_from_slice(&flags_len(SACN_PACKET_LEN - 115));
    out[117] = VECTOR_DMP_SET_PROPERTY;
    out[118] = 0xA1; // address type & data type
    out[119..121].copy_from_slice(&0x0000u16.to_be_bytes()); // first property address
    out[121..123].copy_from_slice(&0x0001u16.to_be_bytes()); // address increment
    out[123..125].copy_from_slice(&((DMX_SLOTS + 1) as u16).to_be_bytes()); // property value count
    out[125] = 0; // DMX start code
}

/// Updates the per-frame fields of a packet prepared by [`sacn_header_into`].
pub fn sacn_frame_into(out: &mut [u8; SACN_PACKET_LEN], sequence: u8, data: &[u8; DMX_SLOTS]) {
    out[111] = sequence;
    out[126..].copy_from_slice(data);
}

/// Multicast group for an sACN universe: 239.255.<hi>.<lo>.
pub fn sacn_multicast_addr(universe: u16) -> std::net::Ipv4Addr {
    std::net::Ipv4Addr::new(239, 255, (universe >> 8) as u8, (universe & 0xFF) as u8)
}

// ---------------------------------------------------------------------------------------------
// Raw frame body sent by the frontend (`dmx_frame`)
// ---------------------------------------------------------------------------------------------

/// Parses `u16 LE count` + `count × (u16 LE universe, 512 bytes)`, calling `f` per universe.
/// Returns the number of universes, or an error when the body is malformed (nothing is applied).
pub fn parse_frame_body<'a>(body: &'a [u8], mut f: impl FnMut(u16, &'a [u8; DMX_SLOTS])) -> Result<usize, String> {
    if body.len() < 2 {
        return Err("dmx_frame: body too short".into());
    }
    let count = u16::from_le_bytes([body[0], body[1]]) as usize;
    let expected = 2 + count * (2 + DMX_SLOTS);
    if body.len() != expected {
        return Err(format!("dmx_frame: expected {expected} bytes for {count} universes, got {}", body.len()));
    }
    let mut off = 2;
    for _ in 0..count {
        let uni = u16::from_le_bytes([body[off], body[off + 1]]);
        let data: &[u8; DMX_SLOTS] = body[off + 2..off + 2 + DMX_SLOTS].try_into().expect("slice length checked");
        f(uni, data);
        off += 2 + DMX_SLOTS;
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ramp() -> [u8; DMX_SLOTS] {
        let mut d = [0u8; DMX_SLOTS];
        for (i, v) in d.iter_mut().enumerate() {
            *v = (i % 256) as u8;
        }
        d
    }

    #[test]
    fn enttec_dmx_framing() {
        let data = ramp();
        let mut msg = [0u8; ENTTEC_DMX_MSG_LEN];
        enttec_dmx_into(&mut msg, &data);
        assert_eq!(msg.len(), 518);
        assert_eq!(&msg[..5], &[0x7E, 6, 0x01, 0x02, 0x00]); // 513 = 0x0201
        assert_eq!(&msg[5..517], &data[..]);
        assert_eq!(msg[517], 0xE7);
        // generic builder agrees
        let mut payload = vec![0u8];
        payload.extend_from_slice(&data);
        assert_eq!(enttec_message(ENTTEC_LABEL_SEND_DMX, &payload), msg.to_vec());
    }

    #[test]
    fn enttec_requests_and_replies() {
        assert_eq!(enttec_get_serial_request(), vec![0x7E, 10, 0, 0, 0xE7]);
        assert_eq!(enttec_get_params_request(), vec![0x7E, 3, 2, 0, 0, 0, 0xE7]);
        // noise + params reply + serial reply
        let mut buf = vec![0x00, 0x13];
        buf.extend(enttec_message(3, &[0x2C, 0x01, 9, 1, 40]));
        buf.extend(enttec_message(10, &[0x78, 0x56, 0x34, 0x12]));
        let serial = enttec_find_reply(&buf, 10).unwrap();
        assert_eq!(enttec_decode_serial(serial).unwrap(), "12345678");
        let p = enttec_decode_params(enttec_find_reply(&buf, 3).unwrap()).unwrap();
        assert_eq!(p.firmware, 300);
        assert_eq!(p.rate_hz, 40);
        assert!(enttec_find_reply(&buf, 6).is_none());
        assert!(enttec_find_reply(&[0x7E, 10, 4, 0, 1, 2], 10).is_none()); // truncated
    }

    #[test]
    fn artdmx_packet_bytes() {
        let data = ramp();
        let mut p = [0u8; ARTDMX_LEN];
        // Net 1, SubNet 2, Universe 3 => 0x0123
        artdmx_into(&mut p, 7, 0, 0x0123, &data);
        assert_eq!(p.len(), 530);
        assert_eq!(&p[..18], &[b'A', b'r', b't', b'-', b'N', b'e', b't', 0, 0x00, 0x50, 0, 14, 7, 0, 0x23, 0x01, 0x02, 0x00]);
        assert_eq!(&p[18..], &data[..]);
        // 15 bit mask
        artdmx_into(&mut p, 1, 0, 0xFFFF, &data);
        assert_eq!((p[14], p[15]), (0xFF, 0x7F));
        assert_eq!(artnet_next_sequence(255), 1);
        assert_eq!(artnet_next_sequence(1), 2);
    }

    #[test]
    fn sacn_packet_layout() {
        let cid: [u8; 16] = core::array::from_fn(|i| i as u8 + 1);
        let data = ramp();
        let mut p = [0u8; SACN_PACKET_LEN];
        sacn_header_into(&mut p, &cid, SACN_SOURCE_NAME, 100, 0x0102);
        sacn_frame_into(&mut p, 42, &data);
        assert_eq!(p.len(), 638);
        assert_eq!(&p[0..4], &[0x00, 0x10, 0x00, 0x00]);
        assert_eq!(&p[4..16], b"ASC-E1.17\0\0\0");
        // root flags & length: 0x7000 | 622
        assert_eq!(u16::from_be_bytes([p[16], p[17]]), 0x7000 | 622);
        assert_eq!(&p[18..22], &[0, 0, 0, 4]);
        assert_eq!(&p[22..38], &cid);
        // framing: 0x7000 | 600
        assert_eq!(u16::from_be_bytes([p[38], p[39]]), 0x7000 | 600);
        assert_eq!(&p[40..44], &[0, 0, 0, 2]);
        assert_eq!(&p[44..52], b"Neveal 2");
        assert!(p[52..108].iter().all(|&b| b == 0));
        assert_eq!(p[108], 100);
        assert_eq!(&p[109..111], &[0, 0]);
        assert_eq!(p[111], 42);
        assert_eq!(p[112], 0);
        assert_eq!(&p[113..115], &[0x01, 0x02]);
        // DMP: 0x7000 | 523
        assert_eq!(u16::from_be_bytes([p[115], p[116]]), 0x7000 | 523);
        assert_eq!(&p[117..126], &[0x02, 0xA1, 0x00, 0x00, 0x00, 0x01, 0x02, 0x01, 0x00]);
        assert_eq!(&p[126..], &data[..]);
        assert_eq!(sacn_multicast_addr(0x0102), std::net::Ipv4Addr::new(239, 255, 1, 2));
        assert_eq!(sacn_multicast_addr(1), std::net::Ipv4Addr::new(239, 255, 0, 1));
    }

    #[test]
    fn frame_body_parsing() {
        let mut body = vec![2u8, 0];
        body.extend_from_slice(&1u16.to_le_bytes());
        body.extend(std::iter::repeat_n(0xAA, 512));
        body.extend_from_slice(&300u16.to_le_bytes());
        body.extend(std::iter::repeat_n(0x55, 512));
        let mut seen = vec![];
        let n = parse_frame_body(&body, |u, d| seen.push((u, d[0], d[511]))).unwrap();
        assert_eq!(n, 2);
        assert_eq!(seen, vec![(1, 0xAA, 0xAA), (300, 0x55, 0x55)]);
        // empty frame is valid
        assert_eq!(parse_frame_body(&[0, 0], |_, _| panic!()).unwrap(), 0);
        // malformed
        assert!(parse_frame_body(&[], |_, _| {}).is_err());
        assert!(parse_frame_body(&body[..body.len() - 1], |_, _| panic!()).is_err());
        assert!(parse_frame_body(&[1, 0, 1, 0], |_, _| panic!()).is_err());
    }
}
