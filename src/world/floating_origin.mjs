// Ironreef: Double-Precision Floating Origin Manager (512m Recenter Threshold).
// Keeps GPU Float32 vertex/camera coordinates near (0, 0, 0) across 50+ km boundless dives.
// Pure ES module (zero DOM / zero Three.js dependencies) for deterministic Node & browser parity.

export const DEFAULT_RECENTER_THRESHOLD_M = 512.0;

export class FloatingOriginManager {
  constructor({ threshold = DEFAULT_RECENTER_THRESHOLD_M, recenterY = false } = {}) {
    this.threshold = Math.max(64.0, Number(threshold) || DEFAULT_RECENTER_THRESHOLD_M);
    this.recenterY = Boolean(recenterY);
    this.originX = 0.0;
    this.originY = 0.0;
    this.originZ = 0.0;
    this.recenterCount = 0;
    this.recenterCount = 0;
    this._listeners = new Set();
    this._originBuf = { x: 0.0, y: 0.0, z: 0.0 };
    this._noShiftResult = { shifted: false, dx: 0, dy: 0, dz: 0, origin: this._originBuf };
  }

  getOrigin() {
    this._originBuf.x = this.originX;
    this._originBuf.y = this.originY;
    this._originBuf.z = this.originZ;
    return this._originBuf;
  }

  /**
   * Register a callback invoked whenever the floating origin recenters:
   *   listener(dx, dy, dz, { x, y, z })
   * Returns an unsubscribe function.
   */
  onShift(listener) {
    if (typeof listener !== 'function') return () => {};
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  /**
   * Convert true double-precision world coordinates to Float32-safe scene-local coordinates.
   */
  worldToScene(wx, wy, wz, out = null) {
    const sx = wx - this.originX;
    const sy = wy - this.originY;
    const sz = wz - this.originZ;
    if (out) {
      if (Array.isArray(out)) {
        out[0] = sx;
        out[1] = sy;
        out[2] = sz;
        return out;
      }
      if (typeof out.set === 'function') {
        out.set(sx, sy, sz);
        return out;
      }
      out.x = sx;
      out.y = sy;
      out.z = sz;
      return out;
    }
    return { x: sx, y: sy, z: sz };
  }

  worldToSceneVec(worldPos, out = null) {
    if (Array.isArray(worldPos)) {
      return this.worldToScene(worldPos[0] || 0, worldPos[1] || 0, worldPos[2] || 0, out);
    }
    return this.worldToScene(worldPos?.x || 0, worldPos?.y || 0, worldPos?.z || 0, out);
  }

  /**
   * Convert scene-local coordinates back to double-precision world coordinates.
   */
  sceneToWorld(sx, sy, sz, out = null) {
    const wx = sx + this.originX;
    const wy = sy + this.originY;
    const wz = sz + this.originZ;
    if (out) {
      if (Array.isArray(out)) {
        out[0] = wx;
        out[1] = wy;
        out[2] = wz;
        return out;
      }
      if (typeof out.set === 'function') {
        out.set(wx, wy, wz);
        return out;
      }
      out.x = wx;
      out.y = wy;
      out.z = wz;
      return out;
    }
    return { x: wx, y: wy, z: wz };
  }

  sceneToWorldVec(scenePos, out = null) {
    if (Array.isArray(scenePos)) {
      return this.sceneToWorld(scenePos[0] || 0, scenePos[1] || 0, scenePos[2] || 0, out);
    }
    return this.sceneToWorld(scenePos?.x || 0, scenePos?.y || 0, scenePos?.z || 0, out);
  }

  /**
   * Check focus world position against the 512m recenter threshold.
   * Accepts either `(wx, wy, wz)` or `({ x, y, z })` or `([wx, wy, wz])`.
   */
  update(wxOrVec, wy = 0, wz = 0) {
    let focusX = 0;
    let focusY = 0;
    let focusZ = 0;
    if (Array.isArray(wxOrVec)) {
      focusX = Number(wxOrVec[0]) || 0;
      focusY = Number(wxOrVec[1]) || 0;
      focusZ = Number(wxOrVec[2]) || 0;
    } else if (wxOrVec && typeof wxOrVec === 'object') {
      focusX = Number(wxOrVec.x) || 0;
      focusY = Number(wxOrVec.y) || 0;
      focusZ = Number(wxOrVec.z) || 0;
    } else {
      focusX = Number(wxOrVec) || 0;
      focusY = Number(wy) || 0;
      focusZ = Number(wz) || 0;
    }

    const relX = focusX - this.originX;
    const relY = this.recenterY ? focusY - this.originY : 0.0;
    const relZ = focusZ - this.originZ;
    const horizDist = Math.hypot(relX, relZ);

    if (horizDist < this.threshold && Math.abs(relY) < this.threshold) {
      this._originBuf.x = this.originX;
      this._originBuf.y = this.originY;
      this._originBuf.z = this.originZ;
      return this._noShiftResult;
    }

    // Snap recenter shift to 64m grid increments so chunk seams and tile UVs stay exact
    const snap = 64.0;
    const dx = Math.round(relX / snap) * snap;
    const dy = this.recenterY ? Math.round(relY / snap) * snap : 0.0;
    const dz = Math.round(relZ / snap) * snap;

    if (dx === 0 && dy === 0 && dz === 0) {
      return this._noShiftResult;
    }

    this.originX += dx;
    this.originY += dy;
    this.originZ += dz;
    this.recenterCount++;

    const origin = this.getOrigin();
    for (const listener of this._listeners) {
      try {
        listener(dx, dy, dz, origin);
      } catch (err) {
        console.error('[FloatingOriginManager] shift listener error:', err);
      }
    }

    return { shifted: true, dx, dy, dz, origin };
  }

  reset() {
    const dx = -this.originX;
    const dy = -this.originY;
    const dz = -this.originZ;
    this.originX = 0.0;
    this.originY = 0.0;
    this.originZ = 0.0;
    this.recenterCount = 0;
    if (dx !== 0 || dy !== 0 || dz !== 0) {
      const origin = this.getOrigin();
      for (const listener of this._listeners) {
        try {
          listener(dx, dy, dz, origin);
        } catch (_) {}
      }
    }
  }
}
