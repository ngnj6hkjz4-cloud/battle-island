function editing(dt) {
    const e = ctl.edit;
    const p = e && G.structs.get(e.k);
    if (!p) { cancelEdit(); return; }
    const b = p.box;

    if (Input.hit('cancelEdit') || Input.hit('buildMode')) { cancelEdit(); return; }
    if (Input.hit('resetEdit') || Input.hit('rotate')) {
      if (p.type === 'ramp') {
        e.dir = (e.dir + 1) & 3;
        Sfx.play('editSel');
      } else {
        resetEdit();
        return;
      }
    }

    const { o, dir } = editAimRay();
    const hit = Build.rayBox(o, dir, b, 10);
    let tile = -1;
    if (hit && p.type !== 'ramp') {
      const hp = { x: o.x + dir.x * hit.t, y: o.y + dir.y * hit.t, z: o.z + dir.z * hit.t };
      if (Build.tileAt) {
        tile = Build.tileAt(p, hp);
      } else {
        const u = p.type === 'wall'
          ? (p.axis === 0 ? (hp.x - b[0]) / (b[3] - b[0]) : (hp.z - b[2]) / (b[5] - b[2]))
          : (hp.x - b[0]) / (b[3] - b[0]);
        const v = p.type === 'wall'
          ? (hp.y - b[1]) / (b[4] - b[1])
          : (hp.z - b[2]) / (b[5] - b[2]);
        const col = U.clamp(Math.floor(u * 3), 0, 2);
        const row = U.clamp(Math.floor(v * 3), 0, 2);
        tile = row * 3 + col;
      }
    }
    e.hover = tile;

    if (p.type !== 'ramp') {
      if (Input.hit('place') && tile >= 0) {
        e.dragMode = e.sel.has(tile) ? 'rem' : 'add';
        e.lastTile = -1;
      }
      if (Input.held('place') && e.dragMode && tile >= 0 && tile !== e.lastTile) {
        if (e.dragMode === 'add') e.sel.add(tile); else e.sel.delete(tile);
        e.lastTile = tile;
        Sfx.play('editSel');
      }
      if (!Input.held('place')) e.dragMode = null;
    }

    if (Input.hit('confirmEdit') || (SETTINGS.confirmEditOnRelease && e.dragMode === null && e.lastTile >= 0 && !Input.held('place'))) {
      confirmEdit();
      return;
    }
    Render.edit(e);
  }

  // ---------- camera ----------
  function updateCamera(dt) {
    const cam = Render.camera;
    const focus = ctl.spectating && ctl.specTarget ? ctl.specTarget : me;
    if (!focus) return;

    const targetFov = ctl.scoped ? 22 : ctl.ads ? 50 : 75;
    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 14);
    cam.updateProjectionMatrix();

    if (shake > 0) shake = Math.max(0, shake - dt * 2.5);
    const sx = (Math.random() - 0.5) * shake * 0.25;
    const sy = (Math.random() - 0.5) * shake * 0.25;

    if (focus.state === 'bus' && G.busPos) {
      const bp = G.busPos(G.time);
      if (bp) {
        cam.position.set(bp.x - U.fwdX(ctl.yaw) * 18, bp.y + 8 - Math.sin(ctl.pitch) * 10, bp.z - U.fwdZ(ctl.yaw) * 18);
        cam.lookAt(bp.x, bp.y, bp.z);
        return;
      }
    }

    if (camY === null) camY = focus.ry + PH.EYE;
    camY += (focus.ry + PH.EYE - camY) * Math.min(1, dt * 18);

    const dist = ctl.scoped ? 0.2 : ctl.ads ? 2.4 : 4.6;
    const rightOff = ctl.scoped ? 0 : 0.75;
    const fx = U.fwdX(ctl.yaw) * Math.cos(ctl.pitch);
    const fy = Math.sin(ctl.pitch);
    const fz = U.fwdZ(ctl.yaw) * Math.cos(ctl.pitch);
    const rx = Math.cos(ctl.yaw);
    const rz = -Math.sin(ctl.yaw);

    const ox = focus.rx + rx * rightOff;
    const oy = camY + 0.3;
    const oz = focus.rz + rz * rightOff;

    let cd = dist;
    if (!ctl.scoped) {
      const h = Phys.ray(G, { x: ox, y: oy, z: oz }, { x: -fx, y: -fy, z: -fz }, dist, { players: [], ignore: focus });
      if (h) cd = Math.max(0.5, h.t - 0.35);
    }

    cam.position.set(ox - fx * cd + sx, oy - fy * cd + sy, oz - fz * cd);
    cam.lookAt(ox + fx * 20, oy + fy * 20, oz + fz * 20);
  }

  function animateMenuAvatar(dt) {
    if (!menuAvatar || !menuGame) return;
    menuT += dt;
    const sp = menuAvatar.spot || { x: 0, y: 0, z: 0, a: 0 };
    const cam = Render.camera;
    const a = sp.a + Math.sin(menuT * 0.15) * 0.25;
    cam.position.set(sp.x + Math.cos(a) * 4.2, sp.y + 1.9, sp.z + Math.sin(a) * 4.2);
    cam.lookAt(sp.x, sp.y + 1.2, sp.z);
    if (Character.animate) Character.animate(menuAvatar, { dt, speed: 0, yaw: a + Math.PI, pitch: 0, onGround: true });
  }

  // ---------- main loop ----------
  function loop(now) {
    requestAnimationFrame(loop);
    const rawDt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    fpsT += rawDt; fpsN++;
    if (fpsT >= 0.5) {
      const el = document.getElementById('fps');
      if (el && !el.classList.contains('hidden')) el.textContent = Math.round(fpsN / fpsT) + ' FPS';
      fpsT = 0; fpsN = 0;
    }

    if (state === 'menu') {
      animateMenuAvatar(rawDt);
      Render.render(menuGame, rawDt);
      return;
    }

    if (!G || !me) return;
    acc += rawDt;
    while (acc >= STEP) {
      if (!paused) controller(STEP);
      physicsStep(STEP);
      if (host) host.step(STEP);
      G.update(STEP);
      acc -= STEP;
    }

    for (const p of G.players.values()) {
      if (p === me) { p.rx = p.x; p.ry = p.y; p.rz = p.z; p.ryaw = ctl.yaw; }
      else {
        p.rx += (p.x - p.rx) * Math.min(1, rawDt * 18);
        p.ry += (p.y - p.ry) * Math.min(1, rawDt * 18);
        p.rz += (p.z - p.rz) * Math.min(1, rawDt * 18);
        p.ryaw = p.yaw;
      }
    }

    if (online) {
      stT += rawDt;
      if (stT >= 1 / 20) { sendState(); stT = 0; }
      if (host) {
        snapT += rawDt;
        if (snapT >= 1 / 20 && host.broadcastSnap) { host.broadcastSnap(); snapT = 0; }
      }
    }

    updateCamera(rawDt);
    Render.render(G, rawDt);
    Hud.update(G, me, ctl, rawDt);
    Input.endFrame && Input.endFrame();
  }

  function setupDev() { window.DEV = { G: () => G, me: () => me, ctl, Main }; }

  window.addEventListener('DOMContentLoaded', boot);

  return {
    boot, startOffline, startOnline, resume, leave,
    placeMenuAvatar,
    getState: () => state,
    getGame: () => G,
    getCtl: () => ctl,
  };
})();
