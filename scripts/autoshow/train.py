"""Trains the "ear" network (dense -> GRU -> heads) with plain numpy: Adam, truncated BPTT, hand-written gradients.

  python scripts/autoshow/train.py <dataset folder> <epochs> <out.ts>

The dataset folder holds the files written by dataset.ts (tr*.bin for training, va.bin for validation).
Output heads: 6 section classes (softmax) + tension, drop, energy, robotic, rhythmic, melodic, vocal, aggressive.
"""
import base64, glob, sys, time
import numpy as np

F, L, S, V = 30, 9, 6, 8
IN, HID = 40, 56
rng = np.random.default_rng(7)

def load(path):
    a = np.fromfile(path, np.float32)
    out, i = [], 0
    while i < len(a):
        n = int(a[i]); i += 1
        m = a[i:i + n * (F + L)].reshape(n, F + L); i += n * (F + L)
        out.append((m[:, :F].copy(), m[:, F:].copy()))
    return out

folder, epochs, outp = sys.argv[1], int(sys.argv[2]), sys.argv[3]
train = [t for p in sorted(glob.glob(folder + "/tr*.bin")) for t in load(p)]
val = load(folder + "/va.bin")
allx = np.concatenate([t[0] for t in train])
mu, sd = allx.mean(0), allx.std(0) + 0.05
ally = np.concatenate([t[1] for t in train])
cw = 1 / np.sqrt(np.bincount(ally[:, 0].astype(int), minlength=S) / len(ally) + 1e-3)
cw = (cw / cw.mean()).astype(np.float32)
vw = np.array([1.5, 0.6, 1.5, 1, 1.2, 0.8, 0.5, 1], np.float32)
print("tracks", len(train), len(val), "class weights", cw.round(2))

g = lambda a, b, s=1.0: (rng.normal(size=(a, b)) * s / np.sqrt(b)).astype(np.float32)
P = dict(A=g(IN, F), a=np.zeros(IN, np.float32),
         W=g(3 * HID, IN), U=np.concatenate([np.linalg.qr(rng.normal(size=(HID, HID)))[0] for _ in range(3)]).astype(np.float32), b=np.zeros(3 * HID, np.float32),
         O=g(S + V, HID), o=np.zeros(S + V, np.float32))
P["b"][:HID] = -1.5  # update gate mostly closed at first: long memory
sig = lambda x: 1 / (1 + np.exp(-np.clip(x, -30, 30)))

def forward(x, h):
    """x: T,B,F"""
    c = []
    ys = np.empty((x.shape[0], x.shape[1], S + V), np.float32)
    for t in range(x.shape[0]):
        e = np.tanh(x[t] @ P["A"].T + P["a"])
        wx = e @ P["W"].T + P["b"]
        z = sig(wx[:, :HID] + h @ P["U"][:HID].T)
        r = sig(wx[:, HID:2 * HID] + h @ P["U"][HID:2 * HID].T)
        n = np.tanh(wx[:, 2 * HID:] + (r * h) @ P["U"][2 * HID:].T)
        h2 = (1 - z) * h + z * n
        ys[t] = h2 @ P["O"].T + P["o"]
        c.append((x[t], e, h, z, r, n, h2))
        h = h2
    return ys, h, c

def loss_grad(ys, y):
    T, B = y.shape[:2]
    lab = y[..., 0].astype(int)
    m = ys[..., :S] - ys[..., :S].max(-1, keepdims=True)
    p = np.exp(m); p /= p.sum(-1, keepdims=True)
    oh = np.eye(S, dtype=np.float32)[lab]
    w = cw[lab][..., None]
    ce = -(np.log(p + 1e-9) * oh).sum(-1) * w[..., 0]
    q = sig(ys[..., S:]); tgt = y[..., 1:]
    bce = -(tgt * np.log(q + 1e-7) + (1 - tgt) * np.log(1 - q + 1e-7)) * vw
    d = np.concatenate([(p - oh) * w, (q - tgt) * vw], -1) / (T * B)
    return ce.mean() + bce.sum(-1).mean(), d

def backward(c, d):
    G = {k: np.zeros_like(v) for k, v in P.items()}
    dh = np.zeros_like(c[0][2])
    Uz, Ur, Un = P["U"][:HID], P["U"][HID:2 * HID], P["U"][2 * HID:]
    for t in range(len(c) - 1, -1, -1):
        x, e, h, z, r, n, h2 = c[t]
        G["O"] += d[t].T @ h2; G["o"] += d[t].sum(0)
        dh = dh + d[t] @ P["O"]
        dn = dh * z * (1 - n * n)
        dz = dh * (n - h) * z * (1 - z)
        drh = dn @ Un
        dr = drh * h * r * (1 - r)
        dw = np.concatenate([dz, dr, dn], 1)
        G["W"] += dw.T @ e; G["b"] += dw.sum(0)
        G["U"][:HID] += dz.T @ h; G["U"][HID:2 * HID] += dr.T @ h; G["U"][2 * HID:] += dn.T @ (r * h)
        de = (dw @ P["W"]) * (1 - e * e)
        G["A"] += de.T @ x; G["a"] += de.sum(0)
        dh = dh * (1 - z) + dz @ Uz + dr @ Ur + drh * r
    return G

def evaluate():
    ok = n = 0; mae = np.zeros(V); conf = np.zeros((S, S), int); hit = tot = 0
    for x, y in val:
        ys, _, _ = forward(((x - mu) / sd)[:, None], np.zeros((1, HID), np.float32))
        ys = ys[:, 0]
        k = ys[:, :S].argmax(1); lab = y[:, 0].astype(int)
        np.add.at(conf, (lab, k), 1)
        ok += (k == lab).sum(); n += len(k)
        mae += np.abs(sig(ys[:, S:]) - y[:, 1:]).sum(0)
    rec = conf.diagonal() / np.maximum(1, conf.sum(1))
    return ok / n, mae / n, rec

BATCH, LEN = 48, 180
M = {k: np.zeros_like(v) for k, v in P.items()}; W2 = {k: np.zeros_like(v) for k, v in P.items()}
steps = sum(len(t[0]) for t in train) // (BATCH * LEN)
best, bestP, it, t0 = 1e9, None, 0, time.time()
for ep in range(epochs):
    tl = 0
    for _ in range(steps):
        xs = np.zeros((LEN, BATCH, F), np.float32); yy = np.zeros((LEN, BATCH, L), np.float32)
        for b in range(BATCH):
            x, y = train[rng.integers(len(train))]
            # either from the start of a track or from the middle (the app can be started at any moment)
            s = 0 if rng.random() < 0.25 else rng.integers(0, max(1, len(x) - LEN))
            k = min(LEN, len(x) - s)
            xs[:k, b] = x[s:s + k]; yy[:k, b] = y[s:s + k]
            if k < LEN: xs[k:, b] = 0; yy[k:, b] = 0
        xs = (xs - mu) / sd + rng.normal(size=xs.shape).astype(np.float32) * 0.12
        ys, _, c = forward(xs.astype(np.float32), np.zeros((BATCH, HID), np.float32))
        l, d = loss_grad(ys, yy); tl += l
        G = backward(c, d)
        nrm = np.sqrt(sum((v ** 2).sum() for v in G.values())); k = min(1, 1 / (nrm + 1e-9))
        it += 1; lr = 3e-3 * 0.5 * (1 + np.cos(np.pi * it / (epochs * steps))) + 1e-5
        for key in P:
            gk = G[key] * k
            M[key] = 0.9 * M[key] + 0.1 * gk; W2[key] = 0.999 * W2[key] + 0.001 * gk * gk
            P[key] -= lr * (M[key] / (1 - 0.9 ** it) / (np.sqrt(W2[key] / (1 - 0.999 ** it)) + 1e-8) + (1e-4 * P[key] if P[key].ndim > 1 else 0))
    if ep % 4 == 3 or ep == epochs - 1:
        acc, mae, rec = evaluate()
        sc = (1 - rec.mean()) + mae.mean()
        if sc < best: best, bestP = sc, {k: v.copy() for k, v in P.items()}
        print(f"ep {ep+1} loss {tl/steps:.3f} acc {acc:.3f} recall {rec.round(2)} mae {mae.round(3)} {time.time()-t0:.0f}s", flush=True)
P = bestP
acc, mae, rec = evaluate()
order = ["mu", "sd", "A", "a", "W", "U", "b", "O", "o"]
vals = dict(P, mu=mu.astype(np.float32), sd=sd.astype(np.float32))
flat = np.concatenate([vals[k].ravel() for k in order]).astype(np.float16)
names = ["tension", "drop", "energy", "robotic", "rhythmic", "melodic", "vocal", "aggressive"]
with open(outp, "w", newline="\n", encoding="utf8") as f:
    f.write("/** GENERATED by scripts/autoshow/train.py: weights of the ear network (float16, base64). Do not edit.\n")
    f.write(f" * Validation on {len(val)} unseen synthetic tracks: section accuracy {acc:.3f}; mean absolute error " + ", ".join(f"{n} {m:.2f}" for n, m in zip(names, mae)) + " */\n")
    f.write(f"export const EAR_SHAPE = {{ features: {F}, dense: {IN}, hidden: {HID}, sections: {S}, values: {V} }};\n")
    f.write('export const EAR_WEIGHTS =\n  "' + base64.b64encode(flat.tobytes()).decode() + '";\n')
print("params", len(flat), "acc", acc, "recall", rec)
