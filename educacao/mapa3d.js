/* Mesa cartográfica derivada da Sala de Situação e do mapa do Rondônia em números. */
function createEducationMap(geography) {
  const T = window.THREE;
  if (!T) return null;
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
  } catch {
    return null;
  }

  if (T.ColorManagement) T.ColorManagement.legacyMode = false;
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6));
  renderer.domElement.className = "map-gl";
  renderer.domElement.setAttribute("aria-hidden", "true");

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36, 1, 1, 650);
  const ray = new T.Raycaster();
  const pointer = new T.Vector2();
  scene.add(new T.HemisphereLight("#f2f8ff", "#7395c3", .86));
  const key = new T.DirectionalLight("#ffffff", .92);
  key.position.set(-48, 90, 58);
  scene.add(key);
  const fill = new T.DirectionalLight("#7bafff", .3);
  fill.position.set(70, 35, -40);
  scene.add(fill);
  const floor = new T.GridHelper(500, 48, "#52749e", "#36577b");
  floor.material.opacity = .32;
  floor.material.transparent = true;
  floor.position.y = -.24;
  scene.add(floor);

  const rings = geography.flatMap(([, , paths]) => paths);
  const extent = rings.flat().reduce((box, [lon, lat]) => ({
    west: Math.min(box.west, lon), east: Math.max(box.east, lon),
    south: Math.min(box.south, lat), north: Math.max(box.north, lat),
  }), { west: Infinity, east: -Infinity, south: Infinity, north: -Infinity });
  const cx = (extent.west + extent.east) / 2;
  const cy = (extent.south + extent.north) / 2;
  const scale = 96 / Math.max(extent.east - extent.west, extent.north - extent.south);
  const point = ([lon, lat]) => new T.Vector2((lon - cx) * scale, (lat - cy) * scale);
  const outline = [];
  const meshes = [];
  const blocks = new Map();
  for (const [id, name, paths, lengths] of geography) {
    const border = new T.LineBasicMaterial({ color: "#c9dcf9", transparent: true, opacity: .56 });
    const top = new T.MeshBasicMaterial({ color: "#5883bb" });
    const side = new T.MeshStandardMaterial({ color: "#345986", roughness: .94 });
    const group = new T.Group();
    let offset = 0;
    const center = new T.Vector3();
    for (const length of lengths) {
      const points = paths[offset].map(point);
      const shape = new T.Shape(points);
      for (const hole of paths.slice(offset + 1, offset + length)) shape.holes.push(new T.Path(hole.map(point)));
      offset += length;
      if (points.length < 4) continue;
      const geometry = new T.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 });
      geometry.rotateX(-Math.PI / 2);
      const mesh = new T.Mesh(geometry, [top, side]);
      mesh.userData.city = id;
      meshes.push(mesh);
      group.add(mesh);
      const perimeter = points.map(p => new T.Vector3(p.x, 1.008, -p.y));
      group.add(new T.LineLoop(new T.BufferGeometry().setFromPoints(perimeter), border));
      const stride = Math.max(1, Math.floor(perimeter.length / 16));
      for (let index = 0; index < perimeter.length; index += stride) outline.push(perimeter[index]);
      if (offset === length) {
        const box = new T.Box2().setFromPoints(points);
        const anchor = box.getCenter(new T.Vector2());
        center.set(anchor.x, 0, -anchor.y);
      }
    }
    scene.add(group);
    blocks.set(id, { id, name, group, center, top, side, border });
  }

  const cameraHome = { azimuth: -.26, elevation: .89, zoom: 1 };
  const cameraView = { ...cameraHome };
  const target = new T.Vector3(0, 3, 0);
  const projected = new T.Vector3();
  function position(distance) {
    const elevation = cameraView.elevation;
    camera.position.set(
      distance * Math.cos(elevation) * Math.sin(cameraView.azimuth),
      target.y + distance * Math.sin(elevation),
      distance * Math.cos(elevation) * Math.cos(cameraView.azimuth),
    );
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }

  let stage, labels, config, dragging, frame = 0, width = 0, height = 0;
  let gone = false;
  const canvas = renderer.domElement;
  const zoom = factor => {
    cameraView.zoom = Math.max(.68, Math.min(2.25, cameraView.zoom * factor));
    invalidate();
  };
  const selected = () => config?.selected;

  function draw() {
    frame = 0;
    if (gone || !stage?.isConnected || !width || !height) return;
    let distance = 150;
    for (let iteration = 0; iteration < 3; iteration++) {
      position(distance);
      let limit = .01;
      for (const vertex of outline) {
        projected.copy(vertex).setY(Math.max(0, 6 - vertex.z * .04)).project(camera);
        limit = Math.max(limit, Math.abs(projected.x) / .86, Math.abs(projected.y) / .83);
      }
      distance *= Math.max(.7, Math.min(1.45, limit));
    }
    position(distance / cameraView.zoom);
    renderer.render(scene, camera);
    drawLabels();
  }

  function invalidate() {
    if (!frame && !gone) frame = requestAnimationFrame(draw);
  }

  function drawLabels() {
    const used = [];
    const labelsToShow = [selected(), ...config.labels].filter(Boolean);
    labels.replaceChildren();
    for (const id of new Set(labelsToShow)) {
      const block = blocks.get(id);
      if (!block) continue;
      projected.copy(block.center).setY(block.group.scale.y + .4).project(camera);
      const rawX = (projected.x + 1) * width / 2;
      const rawY = (1 - projected.y) * height / 2;
      if (rawX < 0 || rawX > width || rawY < 0 || rawY > height) continue;
      const x = Math.max(64, Math.min(width - 64, rawX));
      const below = rawY < 73;
      const y = below ? Math.max(40, rawY + 6) : rawY;
      const cell = { left: x - 63, right: x + 63, top: below ? y : y - 39, bottom: below ? y + 39 : y };
      if (cell.bottom > height - 4) continue;
      if (used.some(other => cell.left < other.right && cell.right > other.left && cell.top < other.bottom && cell.bottom > other.top)) continue;
      const label = document.createElement("div");
      label.className = "map-pin" + (id === selected() ? " selected" : "") + (below ? " below" : "");
      const name = document.createElement("span");
      name.textContent = block.name;
      const number = document.createElement("b");
      number.textContent = config.valueLabel(id);
      label.append(name, number);
      label.style.left = x + "px";
      label.style.top = y + "px";
      used.push(cell);
      labels.append(label);
    }
  }

  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(pointer, camera);
    return ray.intersectObjects(meshes, false)[0]?.object.userData.city;
  }

  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || dragging) return;
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY, ...cameraView, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (dragging?.id === event.pointerId) {
      const dx = event.clientX - dragging.x;
      const dy = event.clientY - dragging.y;
      if (Math.abs(dx) + Math.abs(dy) > 5) dragging.moved = true;
      if (dragging.moved) {
        cameraView.azimuth = dragging.azimuth - dx * .009;
        cameraView.elevation = Math.max(.46, Math.min(1.38, dragging.elevation + dy * .008));
        canvas.style.cursor = "grabbing";
        config.tooltip(event, "");
        invalidate();
        return;
      }
    }
    const id = pick(event);
    canvas.style.cursor = id ? "pointer" : "grab";
    config.tooltip(event, id ? `${blocks.get(id).name} · ${config.valueLabel(id)}` : "");
  });
  canvas.addEventListener("pointerup", event => {
    if (dragging?.id !== event.pointerId) return;
    const id = !dragging.moved && pick(event);
    dragging = null;
    canvas.style.cursor = id ? "pointer" : "grab";
    if (id) config.onPick(id);
  });
  canvas.addEventListener("pointercancel", () => { dragging = null; });
  canvas.addEventListener("pointerleave", event => config?.tooltip(event, ""));
  canvas.addEventListener("wheel", event => {
    if (!event.ctrlKey && !config.expanded) return;
    event.preventDefault();
    zoom(Math.exp(-event.deltaY * .0015));
  }, { passive: false });
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    gone = true;
    canvas.remove();
    stage?.removeAttribute("data-webgl");
    labels?.replaceChildren();
    config?.onUnavailable();
  });

  return {
    attach(host, settings) {
      if (gone) return false;
      stage = host;
      config = settings;
      labels = stage.querySelector(".map-labels");
      if (canvas.parentElement !== stage) stage.prepend(canvas);
      stage.dataset.webgl = "true";
      for (const block of blocks.values()) {
        const value = config.style(block.id);
        block.group.scale.y = value.height;
        block.top.color.set(value.color);
        block.side.color.copy(block.top.color).multiplyScalar(.5);
        block.border.color.set(block.id === selected() ? "#ffd581" : "#e3efff");
        block.border.opacity = block.id === selected() ? 1 : .53;
      }
      width = stage.clientWidth;
      height = stage.clientHeight;
      if (width && height) {
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
      invalidate();
      return true;
    },
    zoom,
    reset() {
      Object.assign(cameraView, cameraHome);
      invalidate();
    },
  };
}
