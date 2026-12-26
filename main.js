/*
 * 《八音盒 · 欢乐颂》网页实时查看器
 * 模型：Blender 5.0 + Python(build_musicbox_v2.py) 程序化生成 -> export_web.py -> GLB
 * 本文件不重建模型，只加载同一个 GLB 并加实时交互/机构联动。
 * 依赖：Three.js r128 + OrbitControls + GLTFLoader（本地 vendor/，MIT）
 */
(function () {
  'use strict';

  // ------------------------------------------------------------ 基础场景
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0908);
  scene.fog = new THREE.Fog(0x0b0908, 26, 55);

  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 200);
  const CAM_HOME = new THREE.Vector3(9.6, 6.8, 12.2); // 由 Blender hero 机位做 Z-up->Y-up 轴变换并拉近
  const TARGET_HOME = new THREE.Vector3(0, 2.2, 0);
  camera.position.copy(CAM_HOME);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  document.body.appendChild(renderer.domElement);

  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.target.copy(TARGET_HOME);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 5;
  controls.maxDistance = 42;
  controls.maxPolarAngle = 1.53;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.7;
  controls.update();

  // ------------------------------------------------------------ 摄影棚环境（给金属提供反射，无需外部 HDRI）
  function buildStudioEnvironment() {
    const env = new THREE.Scene();
    const addCard = function (w, h, color, pos, rot) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: color, side: THREE.DoubleSide })
      );
      m.position.set(pos[0], pos[1], pos[2]);
      if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
      env.add(m);
    };
    addCard(14, 7, 0xfff0dd, [0, 7, 9], [-0.5, 0, 0]);    // 顶部暖白柔光箱
    addCard(7, 7, 0xbfd4ff, [9, 3.5, -1], [0, -Math.PI / 2.4, 0]); // 右侧冷补
    addCard(12, 5, 0xffd9a8, [-2, 5.5, -9], [0.35, 0, 0]);        // 后暖轮廓
    addCard(24, 24, 0x2a211a, [0, -2.2, 0], [-Math.PI / 2, 0, 0]); // 暗色地面反弹
    const pmrem = new THREE.PMREMGenerator(renderer);
    const tex = pmrem.fromScene(env, 0.05).texture;
    pmrem.dispose();
    return tex;
  }
  scene.environment = buildStudioEnvironment();

  // ------------------------------------------------------------ 灯光（与 Blender 三点布光对应，坐标已做 Z-up->Y-up）
  scene.add(new THREE.HemisphereLight(0xfff2e0, 0x1a120c, 0.38));

  const key = new THREE.DirectionalLight(0xffe2c2, 1.7);
  key.position.set(-5.5, 8.8, 7.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -8;
  key.shadow.camera.right = 8;
  key.shadow.camera.top = 9;
  key.shadow.camera.bottom = -5;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 32;
  key.shadow.bias = -0.0006;
  key.target.position.set(0, 2, 0);
  scene.add(key, key.target);

  const rim = new THREE.DirectionalLight(0xffe6c4, 1.2);
  rim.position.set(2, 7.2, -5.8);
  scene.add(rim);

  const fill = new THREE.DirectionalLight(0xaecbff, 0.35);
  fill.position.set(7.5, 4.6, 2.5);
  scene.add(fill);

  const innerWarm = new THREE.PointLight(0xffb866, 0.55, 7);
  innerWarm.position.set(-0.35, 3.1, 0.35);
  scene.add(innerWarm);

  // 地面（代码生成的径向暗角贴图：中心微暖、边缘沉入背景黑，承接阴影）
  function makeGroundTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(256, 256, 30, 256, 256, 256);
    rg.addColorStop(0, '#2a1f15');
    rg.addColorStop(0.55, '#17110b');
    rg.addColorStop(1, '#070504');
    g.fillStyle = rg;
    g.fillRect(0, 0, 512, 512);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(46, 72),
    new THREE.MeshStandardMaterial({
      map: makeGroundTexture(), color: 0xffffff,
      roughness: 0.95, metalness: 0, envMapIntensity: 0.08,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // ------------------------------------------------------------ 交互状态
  const state = {
    playing: true,
    speed: 1.0,
    explodeTarget: 0,
    explode: 0,
    lidTarget: -THREE.MathUtils.degToRad(102),
    lidCurrent: -THREE.MathUtils.degToRad(102),
  };

  const rigs = {};
  const gearSpinners = { barrel: [], idler: [], gov: [] };
  let cylRig = null, crankRig = null, lidHinge = null, lidNode = null, fanNode = null;
  let teeth = [];

  // ------------------------------------------------------------ 加载内嵌 GLB
  function showError(msg) {
    const box = document.createElement('div');
    box.id = 'error-box';
    box.style.display = 'flex';
    box.innerHTML = '<div><b>模型加载失败</b><br/>' + msg +
      '<br/><br/>可改用本地服务器打开：在项目目录执行 ' +
      '<code>python3 -m http.server 8765</code> 然后访问 ' +
      '<code>http://localhost:8765/web/</code></div>';
    document.body.appendChild(box);
    const loading = document.getElementById('loading');
    if (loading) loading.classList.add('hidden');
  }

  function worldPos(root, name) {
    const o = root.getObjectByName(name);
    return o ? o.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  }

  // 把一批物体挂到新建的 rig 组并保持世界变换
  function makeRig(name, center, predicate) {
    const rig = new THREE.Group();
    rig.name = name;
    rig.position.copy(center);
    scene.add(rig);
    return rig;
  }

  function attachMatching(root, rig, predicate) {
    const hits = [];
    root.traverse(function (o) {
      if (predicate(o)) hits.push(o);
    });
    hits.forEach(function (o) { rig.attach(o); });
    return hits;
  }

  // 网页端程序化胡桃木纹（Canvas 2D 生成，零外部贴图）。
  // 有 UV 的盒面正常铺木纹；无 UV 的自定义波浪盖会采样 (0,0) 的平均木色，不会变黑。
  function makeWoodTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#7c4620');
    grad.addColorStop(0.5, '#6b3a18');
    grad.addColorStop(1, '#75401c');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
    let seed = 7;
    const rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 95; i++) {
      const y = rnd() * 512;
      const amp = 3 + rnd() * 9;
      const freq = 0.008 + rnd() * 0.02;
      g.beginPath();
      for (let x = 0; x <= 512; x += 8) {
        const yy = y + Math.sin(x * freq + i) * amp + Math.sin(x * 0.05 + i * 2.0) * 2.0;
        if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
      }
      g.strokeStyle = rnd() < 0.62
        ? 'rgba(46,22,8,' + (0.05 + rnd() * 0.16).toFixed(3) + ')'
        : 'rgba(214,150,86,' + (0.04 + rnd() * 0.10).toFixed(3) + ')';
      g.lineWidth = 0.6 + rnd() * 2.2;
      g.stroke();
    }
    for (let k = 0; k < 4; k++) {
      const kx = 60 + rnd() * 392, ky = 60 + rnd() * 392;
      for (let r = 20; r > 2; r -= 3) {
        g.beginPath();
        g.ellipse(kx, ky, r * 1.5, r, 0.2, 0, Math.PI * 2);
        g.strokeStyle = 'rgba(40,18,6,' + (0.10 + (20 - r) * 0.012).toFixed(3) + ')';
        g.lineWidth = 1.4;
        g.stroke();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1.4, 1.4);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  // glTF 材质后处理：补木纹、按金属度调整环境反射强度
  function polishMaterials(model) {
    const woodTex = makeWoodTexture();
    model.traverse(function (o) {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m) {
        if (!m) return;
        if (m.name === 'Wood_Burl_Walnut') {
          m.map = woodTex;
          m.color.setRGB(1, 1, 1);
          m.roughness = 0.46;
          m.metalness = 0.0;
          m.envMapIntensity = 0.5;
          if ('clearcoat' in m) { m.clearcoat = 0.0; m.clearcoatRoughness = 1.0; }
          m.needsUpdate = true;
        } else if (m.name === 'Velvet_Navy') {
          m.envMapIntensity = 0.25;
        } else if (typeof m.metalness === 'number' && m.metalness >= 0.8) {
          m.envMapIntensity = 1.15;
        } else {
          m.envMapIntensity = 0.6;
        }
      });
    });
  }

  function buildRigging(model) {
    // 五个爆炸组的轴心取自代表性零件的世界坐标（自动适配 glTF 轴变换）
    const cylCenter = worldPos(model, 'CylinderDrum');
    const combCenter = worldPos(model, 'CombPlate');
    const barrelCenter = worldPos(model, 'SpringBarrel');
    const govCenter = worldPos(model, 'GovShaft');
    const plateCenter = worldPos(model, 'Bedplate');
    const crankCenter = worldPos(model, 'CrankShaft');
    const lidCenter = worldPos(model, 'LidPivot');

    // 注意：add_gear 生成名为 <Name> 的根空物体和 <Name>_Cog/_Hub 子网格，
    // 所以齿轮只挂「根节点」，子网格随根走，不能用前缀把 _Cog/_Hub 也单独挂走。
    const exact = function (names) {
      const set = {};
      names.forEach(function (n) { set[n] = true; });
      return function (o) { return !!set[o.name]; };
    };

    // 音筒总成（含针、两端齿轮根、轴承座）
    cylRig = makeRig('CylinderRig', cylCenter);
    attachMatching(model, cylRig, function (o) {
      return o.name === 'GearCylL' || o.name === 'GearCylR' ||
        /^(CylinderDrum|CylinderEndCap|CylinderAxle|Pin_|Bearing)/.test(o.name);
    });

    // 音簧梳总成（21 齿 + 根部钢板 + 压板 + 螺丝）
    rigs.comb = makeRig('CombRig', combCenter);
    const toothHits = attachMatching(model, rigs.comb, function (o) {
      return /^(CombTooth_|CombPlate|CombClamp|CombScrew)/.test(o.name);
    });
    teeth = toothHits.filter(function (o) { return o.name.indexOf('CombTooth_') === 0; })
                     .sort(function (a, b) { return a.name.localeCompare(b.name); });

    // 发条盒 + 大齿圈（只挂 BarrelGreatWheel 根，齿盘子网格随根）
    rigs.barrel = makeRig('BarrelRig', barrelCenter);
    attachMatching(model, rigs.barrel, function (o) {
      return /^(SpringBarrel|BarrelFaceRing|BarrelCenterScrew)/.test(o.name) ||
             o.name === 'BarrelGreatWheel';
    });

    // 调速齿轮 + 风叶 + 轴承（GearIdler/GearGov/GovernorFan 都只挂根）
    rigs.gov = makeRig('GovRig', govCenter);
    attachMatching(model, rigs.gov, exact([
      'GearIdler', 'GearGov', 'GovernorFan',
      'GovBearingBlock', 'GovBearing', 'GovShaft',
    ]));
    fanNode = rigs.gov.getObjectByName('GovernorFan');

    // 炮铜底板 + 螺丝（爆炸时向上抬，避免像 cut1 那样下移被盒内衬挡住）
    rigs.plate = makeRig('PlateRig', plateCenter);
    attachMatching(model, rigs.plate, function (o) {
      return /^(Bedplate|BedScrew)/.test(o.name);
    });

    // 手摇柄总成（绕 X 轴转；CrankPlate 留在盒身上）
    crankRig = makeRig('CrankRig', crankCenter);
    attachMatching(model, crankRig, function (o) {
      return /^(CrankSArm|CrankGrip|CrankGripEnd|CrankShaft)/.test(o.name);
    });

    // 盒盖铰链：在铰链点建组，把 LidPivot 挂进来并清掉它自带的 -102° 旋转，改由铰链组控制
    lidHinge = new THREE.Group();
    lidHinge.name = 'LidHinge';
    lidHinge.position.copy(lidCenter);
    scene.add(lidHinge);
    lidNode = model.getObjectByName('LidPivot');
    if (lidNode) {
      lidHinge.attach(lidNode);
      lidNode.quaternion.identity();
      lidNode.rotation.set(0, 0, 0);
    }
    lidHinge.rotation.x = state.lidCurrent;

    // 收集需要绕自身局部 Z 旋转的齿轮齿盘（add_gear 的 _Cog/_Hub 子网格）
    function collectGear(prefix, bucket) {
      const root = scene.getObjectByName(prefix); // 齿轮根已被挂到各 rig（scene 子树）
      if (!root) return;
      root.traverse(function (o) {
        if (o.isMesh) gearSpinners[bucket].push(o);
      });
    }
    collectGear('BarrelGreatWheel', 'barrel');
    collectGear('GearIdler', 'idler');
    collectGear('GearGov', 'gov');

    // 阴影
    model.traverse(function (o) {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  // 爆炸偏移（Three Y 轴向上；由 Blender 偏移 (dx,dy,dz) 做 (dx,dz,-dy) 轴变换）
  const EXPLODE_OFFSETS = {
    cyl:    new THREE.Vector3(0.0, 0.95, -0.05),
    comb:   new THREE.Vector3(0.0, 0.55,  0.95),
    barrel: new THREE.Vector3(-0.85, 0.55, -0.30),
    gov:    new THREE.Vector3(0.85, 0.50,  0.35),
    plate:  new THREE.Vector3(0.0, 1.15,  0.0),
  };
  const basePositions = {};

  function applyExplode(e) {
    const s = e * e * (3 - 2 * e); // smoothstep
    const map = [
      [cylRig, 'cyl'], [rigs.comb, 'comb'], [rigs.barrel, 'barrel'],
      [rigs.gov, 'gov'], [rigs.plate, 'plate'],
    ];
    map.forEach(function (pair) {
      const rig = pair[0], key = pair[1];
      if (!rig) return;
      if (!basePositions[key]) basePositions[key] = rig.position.clone();
      rig.position.copy(basePositions[key]).addScaledVector(EXPLODE_OFFSETS[key], s);
    });
  }

  // ------------------------------------------------------------ 动画循环
  const clock = new THREE.Clock();
  let spinAngle = 0;

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    if (state.playing) {
      // 一个 32 拍乐句 = 20s（BPM96），音筒一圈
      spinAngle += dt * (Math.PI * 2 / 20.0) * state.speed;
    }

    if (cylRig) cylRig.rotation.x = spinAngle;
    if (crankRig) crankRig.rotation.x = spinAngle; // 摇柄与音筒同向同速（视觉联动）

    // 齿轮齿数比：发条盒30T←16T；惰轮12T←18T；调速8T←12T 升速
    const barrelA = -spinAngle * (16 / 30);
    const idlerA = -spinAngle * (18 / 12);
    const govA = -idlerA * (12 / 8);
    gearSpinners.barrel.forEach(function (m) { m.rotation.z = barrelA; });
    gearSpinners.idler.forEach(function (m) { m.rotation.z = idlerA; });
    gearSpinners.gov.forEach(function (m) { m.rotation.z = govA; });
    if (fanNode) fanNode.rotation.x = govA;

    // 音簧极轻抖动（按齿序号给相位）
    if (state.playing) {
      teeth.forEach(function (tooth, i) {
        tooth.rotation.x = 0.010 * Math.sin(t * (6.5 + 0.22 * i) + i * 0.7);
      });
    }

    // 爆炸展开平滑过渡
    state.explode += (state.explodeTarget - state.explode) * Math.min(1, dt * 5.5);
    applyExplode(state.explode);

    // 盒盖角度平滑
    state.lidCurrent += (state.lidTarget - state.lidCurrent) * Math.min(1, dt * 6);
    if (lidHinge) lidHinge.rotation.x = state.lidCurrent;

    controls.update();
    renderer.render(scene, camera);
  }

  // ------------------------------------------------------------ UI
  function bindUI() {
    const btnPlay = document.getElementById('btn-play');
    const btnRotate = document.getElementById('btn-rotate');
    const btnExplode = document.getElementById('btn-explode');
    const lid = document.getElementById('lid-angle');
    const lidVal = document.getElementById('lid-value');
    const speed = document.getElementById('speed');
    const speedVal = document.getElementById('speed-value');
    const btnReset = document.getElementById('btn-reset');

    btnPlay.addEventListener('click', function () {
      state.playing = !state.playing;
      btnPlay.classList.toggle('active', state.playing);
      btnPlay.textContent = state.playing ? '⏸ 暂停转动' : '▶ 播放转动';
    });
    btnRotate.addEventListener('click', function () {
      controls.autoRotate = !controls.autoRotate;
      btnRotate.classList.toggle('active', controls.autoRotate);
    });
    btnExplode.addEventListener('click', function () {
      state.explodeTarget = state.explodeTarget > 0.5 ? 0 : 1;
      btnExplode.classList.toggle('active', state.explodeTarget > 0.5);
    });
    if (state.explodeTarget > 0.5) btnExplode.classList.add('active');
    lid.addEventListener('input', function () {
      const deg = parseInt(lid.value, 10);
      // 只允许 30°–102°：小于约 25° 盒盖会与偏高的机芯穿模（cut2 下沉机芯后才能真合盖）
      state.lidTarget = -THREE.MathUtils.degToRad(deg);
      lidVal.textContent = deg + '°';
    });
    speed.addEventListener('input', function () {
      state.speed = parseFloat(speed.value);
      speedVal.textContent = state.speed.toFixed(2).replace(/0$/, '') + '×';
    });
    btnReset.addEventListener('click', function () {
      camera.position.copy(CAM_HOME);
      controls.target.copy(TARGET_HOME);
      controls.update();
    });

    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  // ------------------------------------------------------------ 启动
  try {
    if (!window.MUSICBOX_GLB_B64) throw new Error('未找到内嵌模型数据 musicbox_model.js');
    const binary = Uint8Array.from(atob(window.MUSICBOX_GLB_B64), function (c) {
      return c.charCodeAt(0);
    });
    new THREE.GLTFLoader().parse(binary.buffer, '', function (gltf) {
      const model = gltf.scene;
      model.name = 'MusicBoxGLB';
      scene.add(model);
      polishMaterials(model);
      buildRigging(model);
      // 自检/分享用 URL hash：#explode 初始即为爆炸视图
      if (window.location.hash.indexOf('explode') >= 0) state.explodeTarget = 1;
      bindUI();
      animate();
      const loading = document.getElementById('loading');
      if (loading) loading.classList.add('hidden');
      setTimeout(function () { if (loading) loading.style.display = 'none'; }, 600);
    }, function (err) {
      showError((err && err.message) ? err.message : String(err));
    });
  } catch (err) {
    showError((err && err.message) ? err.message : String(err));
  }
})();
