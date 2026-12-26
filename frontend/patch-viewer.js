import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export function prepare(root) {
  const materials = new Set();
  root.traverse(obj => {
    if (obj.isMesh) for (const mat of [].concat(obj.material)) materials.add(mat);
  });
  const glass = [];
  const globe = [...materials].some(m => /^hideout_snowglobe_glass/i.test(m.name));
  for (const mat of materials) {
    // The revised globe includes a second sphere with a fir texture.
    if (globe && /^hideout_alphatest_buttonoutline/i.test(mat.name)) mat.visible = false;
    // Source 2 exports this shell as an opaque, double-sided metallic surface.
    if (/^hideout_snowglobe_glass/i.test(mat.name) ||
        (mat.userData.F_GLASS || /(^|_)glass(_|$)/i.test(mat.name)) &&
        !mat.transparent && !mat.alphaTest && !mat.transmission) {
      glass.push(mat);
      Object.assign(mat, { transparent: true, depthWrite: false, side: T.FrontSide,
        opacity: .11, metalness: 0, roughness: .18, envMapIntensity: 1.5 });
      if (globe) mat.color.set(0xbde9ff);
      // Keep the city legible while outlining the sphere against light backgrounds.
      mat.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
          float edge = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          diffuseColor.a += .65 * edge * edge;
          #include <opaque_fragment>
        `);
      };
    }
    if (mat.transparent) mat.depthWrite = false;
    if (!/^hideout_winter2026_medium_color/i.test(mat.name) && mat.emissiveMap && mat.map && (mat.userData.F_SELF_ILLUM ||
        /self_?illum/i.test(mat.emissiveMap.name))) {
      // Use the source mask to light the underlying paint instead of adding white.
      const prior = mat.onBeforeCompile;
      mat.onBeforeCompile = function(shader, renderer) {
        prior.call(this, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\n totalEmissiveRadiance *= diffuseColor.rgb;");
      };
    }
    // This mask controls illumination of the painted lid, not white paint.
    if (/^hideout_winter2026_medium_color/i.test(mat.name) && mat.emissiveMap) {
      mat.emissiveMap = mat.map;
      mat.emissiveIntensity = .18;
    }
    if (/^hideout_vertex_metal_chrome/i.test(mat.name)) {
      mat.metalness = .55;
      mat.roughness = .34;
    }
  }
  return glass;
}

export function dispose(root) {
  const textures = new Set();
  root.traverse(obj => {
    obj.geometry?.dispose();
    obj.skeleton?.dispose();
    for (const mat of [].concat(obj.material || [])) {
      for (const val of Object.values(mat)) if (val?.isTexture) textures.add(val);
      mat.dispose();
    }
  });
  for (const tex of textures) {
    tex.dispose();
    tex.image?.close?.();
  }
}

function download(view, name) {
  const { renderer, camera, scene, canvas } = view;
  const w = canvas.width, h = canvas.height;
  const scale = 2560 / Math.max(w, h);
  // Only the WebGL framebuffer is exported. The checkerboard belongs to the page.
  try {
    renderer.setSize(Math.round(w * scale), Math.round(h * scale), false);
    renderer.render(scene, camera);
    canvas.toBlob(blob => {
      if (!blob) return view.error("Не удалось создать PNG.");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    }, "image/png");
  } finally {
    renderer.setSize(w, h, false);
    renderer.render(scene, camera);
  }
}

export function mount(dialog, filename, error) {
  const views = [];
  let closed = false;

  const draw = v => v.renderer.render(v.scene, v.camera);
  function sync(source) {
    for (const v of views) {
      if (source !== v) {
        v.camera.position.copy(source.camera.position);
        v.camera.quaternion.copy(source.camera.quaternion);
        v.controls.target.copy(source.controls.target);
      }
      draw(v);
    }
  }
  dialog.addEventListener("close", () => {
    closed = true;
    for (const v of views) {
      v.observer.disconnect();
      v.controls.dispose();
      dispose(v.scene);
      v.environment.dispose();
      v.renderer.dispose();
      v.renderer.forceContextLoss();
    }
  }, { once: true });

  for (const pane of dialog.querySelectorAll(".cmp-pane")) {
    const canvas = pane.querySelector("canvas");
    const button = pane.querySelector("[data-png]");
    const status = pane.querySelector("[role=status]");
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(32, 1, .01, 100);
    const renderer = new T.WebGLRenderer({canvas, alpha:true, antialias:true, preserveDrawingBuffer:true});
    renderer.setClearColor(0, 0);
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = .92;
    const pmrem = new T.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const environment = pmrem.fromScene(room, .04);
    room.dispose();
    pmrem.dispose();
    scene.environment = environment.texture;
    scene.environmentIntensity = .55;
    const key = new T.DirectionalLight(0xfff4e4, 1.65);
    key.position.set(-2, 4, 3);
    const rim = new T.DirectionalLight(0xcfe8ff, 1.25);
    rim.position.set(3, 2, -3);
    scene.add(key, rim, new T.HemisphereLight(0xffffff, 0x64564c, .45));
    const controls = new OrbitControls(camera, canvas);
    controls.minDistance = .3;
    controls.maxDistance = 15;
    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      draw(view);
    };
    const observer = new ResizeObserver(resize);
    const view = {scene, camera, renderer, canvas, controls, environment, observer, error};
    if (views.length) {
      camera.position.copy(views[0].camera.position);
    } else {
      camera.position.set(.35, .39, 1).normalize().multiplyScalar(3.95 * Math.max(1, canvas.clientHeight / canvas.clientWidth));
    }
    controls.update();
    views.push(view);
    controls.addEventListener("change", () => sync(view));
    observer.observe(canvas);
    resize();
    const manager = new T.LoadingManager();
    let failedTexture = false;
    manager.onError = () => { failedTexture = true; };
    const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
    loader.loadAsync(canvas.dataset.src).then(({scene: root}) => {
      if (closed) return dispose(root);
      if (failedTexture) {
        dispose(root);
        status.textContent = "Не удалось загрузить текстуры. Откройте модель повторно.";
        return;
      }
      const glass = prepare(root);
      const bounds = new T.Box3().setFromObject(root, true);
      const radius = bounds.getBoundingSphere(new T.Sphere()).radius;
      if (!Number.isFinite(radius) || !radius) throw new Error("Empty model");
      const pivot = new T.Group();
      pivot.add(root);
      pivot.scale.setScalar(1 / radius);
      pivot.position.copy(bounds.getCenter(new T.Vector3())).multiplyScalar(-1 / radius);
      scene.add(pivot);
      if (glass.length) {
        const toggle = pane.querySelector("[data-glass]");
        toggle.hidden = false;
        toggle.onclick = () => {
          const visible = !glass[0].visible;
          for (const material of glass) material.visible = visible;
          toggle.textContent = visible ? "Убрать стекло" : "Вернуть стекло";
          draw(view);
        };
      }
      draw(view);
      status.hidden = true;
      button.disabled = false;
      button.onclick = () => download(view, filename + "-" + button.dataset.png + ".png");
    }).catch(err => {
      console.warn(err);
      status.textContent = "Модель недоступна. Если патч только вышел, откройте её после публикации.";
    });
  }
}
