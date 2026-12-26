/*
 * 《八音盒 · 欢乐颂》网页实时交互查看器（cut2-web）
 * 模型来自 Blender 5.0 + scripts/build_musicbox_v2.py 代码生成并导出的同一个 GLB。
 * 交互：OrbitControls 转视角；直接拖右侧摇杆摇响；直接拖盒盖/金钮开合；
 *       爆炸视图；盒盖/速度滑块；WebAudio 按音筒针位逐针合成八音盒音色。
 * 依赖：Three.js r128 + OrbitControls + GLTFLoader（本地 vendor/，MIT）。
 */
(function () {
  'use strict';

  // ------------------------------------------------------------ hash 自检参数
  var hash = (window.location.hash || '').replace(/^#/, '');
  var H = {};
  hash.split('&').forEach(function (kv) {
    var p = kv.split('=');
    H[decodeURIComponent(p[0])] = p[1] === undefined ? true : decodeURIComponent(p[1]);
  });

  // ------------------------------------------------------------ 基础场景
  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0908);
  scene.fog = new THREE.Fog(0x0b0908, 26, 55);

  var camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 200);
  var CAM_HOME = new THREE.Vector3(9.6, 6.6, 12.0);
  var TARGET_HOME = new THREE.Vector3(0, 1.85, 0);
  camera.position.copy(CAM_HOME);

  var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = true; // 盒盖/机构运动时地面阴影逐帧更新
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  document.body.appendChild(renderer.domElement);

  var controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.target.copy(TARGET_HOME);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 5;
  controls.maxDistance = 42;
  controls.maxPolarAngle = 1.53;
  controls.autoRotate = false; // 默认不自己转，把操作权交给用户
  controls.autoRotateSpeed = 0.7;
  controls.update();

  // ------------------------------------------------------------ 摄影棚环境反射
  function buildStudioEnvironment() {
    var env = new THREE.Scene();
    function card(w, h, color, pos, rot) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: color, side: THREE.DoubleSide }));
      m.position.set(pos[0], pos[1], pos[2]);
      if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
      env.add(m);
    }
    card(14, 7, 0xfff0dd, [0, 7, 9], [-0.5, 0, 0]);
    card(7, 7, 0xbfd4ff, [9, 3.5, -1], [0, -Math.PI / 2.4, 0]);
    card(12, 5, 0xffd9a8, [-2, 5.5, -9], [0.35, 0, 0]);
    card(24, 24, 0x2a211a, [0, -2.2, 0], [-Math.PI / 2, 0, 0]);
    var pmrem = new THREE.PMREMGenerator(renderer);
    var tex = pmrem.fromScene(env, 0.05).texture;
    pmrem.dispose();
    return tex;
  }
  scene.environment = buildStudioEnvironment();

  // ------------------------------------------------------------ 灯光（主光移到后上方，
  // 让盒盖开合时影子扫到前方地面，变化肉眼可见）
  scene.add(new THREE.HemisphereLight(0xfff2e0, 0x1a120c, 0.32));

  var key = new THREE.DirectionalLight(0xffe2c2, 1.32);
  key.position.set(-4.5, 9.5, -6.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -8;
  key.shadow.camera.right = 8;
  key.shadow.camera.top = 9;
  key.shadow.camera.bottom = -5;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 32;
  key.shadow.bias = -0.0006;
  key.target.position.set(0, 1.6, 0);
  scene.add(key, key.target);

  var rim = new THREE.DirectionalLight(0xffe6c4, 1.25);
  rim.position.set(2, 7.2, -5.8);
  scene.add(rim);

  var fill = new THREE.DirectionalLight(0xaecbff, 0.5);
  fill.position.set(7.5, 4.6, 6.5);
  scene.add(fill);

  var frontWarm = new THREE.DirectionalLight(0xffe9d2, 0.55);
  frontWarm.position.set(-3, 4.5, 9);
  scene.add(frontWarm);

  // 机芯暖光随 cut2 机芯下沉移进盒腔（低于闭合盖面，避免在盖顶烤出白斑）
  var innerWarm = new THREE.PointLight(0xffb866, 0.5, 4.5);
  innerWarm.position.set(-0.35, 1.45, 0.35);
  scene.add(innerWarm);

  // ------------------------------------------------------------ 径向暗角地面
  function makeGroundTexture() {
    var c = document.createElement('canvas');
    c.width = c.height = 512;
    var g = c.getContext('2d');
    var rg = g.createRadialGradient(256, 256, 30, 256, 256, 256);
    rg.addColorStop(0, '#2a1f15');
    rg.addColorStop(0.55, '#17110b');
    rg.addColorStop(1, '#070504');
    g.fillStyle = rg;
    g.fillRect(0, 0, 512, 512);
    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }
  var ground = new THREE.Mesh(
    new THREE.CircleGeometry(46, 72),
    new THREE.MeshStandardMaterial({
      map: makeGroundTexture(), color: 0xffffff,
      roughness: 0.95, metalness: 0, envMapIntensity: 0.08,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // ------------------------------------------------------------ 状态
  var TAU = Math.PI * 2;
  var PIN_DATA = (window.MUSIC_BOX_DATA && window.MUSIC_BOX_DATA.pins) || [];
  var TRIG_ANGLE = (window.MUSIC_BOX_DATA && window.MUSIC_BOX_DATA.triggerAngle) || 4.069;
  var PHRASE_SECONDS = (window.MUSIC_BOX_DATA && window.MUSIC_BOX_DATA.phraseSeconds) || 20;

  var state = {
    autoPlay: H.autoplay === '1',
    speed: 1.0,
    soundOn: false,
    explodeTarget: H.explode !== undefined ? 1 : 0,
    explode: 0,
    lidTarget: H.lid !== undefined ? -THREE.MathUtils.degToRad(parseFloat(H.lid)) : -THREE.MathUtils.degToRad(102),
    lidCurrent: H.lid !== undefined ? -THREE.MathUtils.degToRad(parseFloat(H.lid)) : -THREE.MathUtils.degToRad(102),
  };

  var spinAngle = 0;          // 音筒/齿轮/摇柄统一转角（rad）
  var teeth = [];
  var toothKick = [];
  var lastCycle = PIN_DATA.map(function (p) {
    return Math.floor((spinAngle + p.a - TRIG_ANGLE) / TAU);
  });

  // ------------------------------------------------------------ WebAudio 八音盒合成
  var actx = null, master = null, delaySend = null;
  function initAudio() {
    if (actx) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    actx = new AC();
    master = actx.createGain();
    master.gain.value = 0.9;
    var comp = actx.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(actx.destination);
    var delay = actx.createDelay(1.0);
    delay.delayTime.value = 0.234;
    var fb = actx.createGain(); fb.gain.value = 0.28;
    var wet = actx.createGain(); wet.gain.value = 0.16;
    delay.connect(fb); fb.connect(delay);
    delay.connect(wet); wet.connect(master);
    delaySend = actx.createGain();
    delaySend.gain.value = 0.5;
    delaySend.connect(delay);
  }
  function midiFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function playNote(midi, vel) {
    if (!state.soundOn || !actx) return;
    if (actx.state === 'suspended') actx.resume();
    var t0 = actx.currentTime;
    var f = midiFreq(midi);
    var partials = [
      [1.00, 0.20, 2.6], [2.01, 0.085, 4.4],
      [2.76, 0.055, 6.2], [5.40, 0.022, 9.5],
    ];
    var voice = actx.createGain();
    voice.gain.setValueAtTime(0.9 * (vel || 0.8), t0);
    voice.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.7);
    voice.connect(master);
    var ds = actx.createGain(); ds.gain.value = 0.32;
    voice.connect(ds); ds.connect(delaySend);
    partials.forEach(function (pp) {
      var osc = actx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f * pp[0];
      var pg = actx.createGain();
      pg.gain.setValueAtTime(pp[1], t0);
      pg.gain.exponentialRampToValueAtTime(0.0001, t0 + pp[2]);
      osc.connect(pg); pg.connect(voice);
      osc.start(t0);
      osc.stop(t0 + pp[2] + 0.05);
    });
  }
  function setSound(on) {
    state.soundOn = on;
    if (on) { initAudio(); if (actx && actx.state === 'suspended') actx.resume(); }
    var btn = document.getElementById('btn-sound');
    if (btn) {
      btn.classList.toggle('active', on);
      btn.textContent = on ? '🔊 声音开' : '🔇 开启声音';
    }
  }

  // ------------------------------------------------------------ 材质后处理（Canvas 木纹）
  function makeWoodTexture() {
    var c = document.createElement('canvas');
    c.width = c.height = 512;
    var g = c.getContext('2d');
    var grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#7c4620'); grad.addColorStop(0.5, '#6b3a18'); grad.addColorStop(1, '#75401c');
    g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    for (var i = 0; i < 95; i++) {
      var y = rnd() * 512, amp = 3 + rnd() * 9, freq = 0.008 + rnd() * 0.02;
      g.beginPath();
      for (var x = 0; x <= 512; x += 8) {
        var yy = y + Math.sin(x * freq + i) * amp + Math.sin(x * 0.05 + i * 2) * 2;
        if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
      }
      g.strokeStyle = rnd() < 0.62
        ? 'rgba(46,22,8,' + (0.05 + rnd() * 0.16).toFixed(3) + ')'
        : 'rgba(214,150,86,' + (0.04 + rnd() * 0.10).toFixed(3) + ')';
      g.lineWidth = 0.6 + rnd() * 2.2;
      g.stroke();
    }
    for (var k = 0; k < 4; k++) {
      var kx = 60 + rnd() * 392, ky = 60 + rnd() * 392;
      for (var r = 20; r > 2; r -= 3) {
        g.beginPath();
        g.ellipse(kx, ky, r * 1.5, r, 0.2, 0, Math.PI * 2);
        g.strokeStyle = 'rgba(40,18,6,' + (0.10 + (20 - r) * 0.012).toFixed(3) + ')';
        g.lineWidth = 1.4; g.stroke();
      }
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1.4, 1.4);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  function polishMaterials(model) {
    var woodTex = makeWoodTexture();
    model.traverse(function (o) {
      if (!o.isMesh || !o.material) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m) {
        if (!m) return;
        if (m.name === 'Wood_Burl_Walnut') {
          m.map = woodTex; m.color.setRGB(0.96, 0.90, 0.82);
          m.roughness = 0.62; m.metalness = 0; m.envMapIntensity = 0.32;
          if ('clearcoat' in m) { m.clearcoat = 0; m.clearcoatRoughness = 1; }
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

  // ------------------------------------------------------------ 装配 rig
  var rigs = {};
  var gearSpinners = { barrel: [], idler: [], gov: [] };
  var cylRig = null, crankRig = null, lidHinge = null, fanNode = null;
  var stays = [];

  function worldPos(root, name) {
    var o = root.getObjectByName(name);
    return o ? o.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  }
  function makeRig(name, center) {
    var rig = new THREE.Group();
    rig.name = name; rig.position.copy(center); scene.add(rig); return rig;
  }
  function attachMatching(root, rig, predicate) {
    var hits = [];
    root.traverse(function (o) { if (predicate(o)) hits.push(o); });
    hits.forEach(function (o) { rig.attach(o); });
    return hits;
  }

  // 把导出的直圆柱撑杆段烘焙成「中心在原点、长轴方向明确」的可重定向骨段
  function bakeSegment(name) {
    var m = scene.getObjectByName(name);
    if (!m) return null;
    m.updateMatrixWorld(true);
    var geo = m.geometry.clone();
    geo.applyMatrix4(m.matrixWorld);
    geo.computeBoundingBox();
    var center = geo.boundingBox.getCenter(new THREE.Vector3());
    var size = geo.boundingBox.getSize(new THREE.Vector3());
    geo.translate(-center.x, -center.y, -center.z);
    geo.computeBoundingBox();
    var axis = (size.x >= size.y && size.x >= size.z) ? new THREE.Vector3(1, 0, 0)
      : (size.y >= size.z ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1));
    var mesh = new THREE.Mesh(geo, m.material);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.position.copy(center);
    scene.add(mesh);
    m.visible = false;
    return { mesh: mesh, baseDir: axis.clone(), center0: center.clone() };
  }

  function buildRigging(model) {
    var cylCenter = worldPos(model, 'CylinderDrum');
    var combCenter = worldPos(model, 'CombPlate');
    var barrelCenter = worldPos(model, 'SpringBarrel');
    var govCenter = worldPos(model, 'GovShaft');
    var plateCenter = worldPos(model, 'Bedplate');
    var crankCenter = worldPos(model, 'CrankShaft');
    var lidCenter = worldPos(model, 'LidPivot');

    cylRig = makeRig('CylinderRig', cylCenter);
    attachMatching(model, cylRig, function (o) {
      return o.name === 'GearCylL' || o.name === 'GearCylR' ||
        /^(CylinderDrum|CylinderEndCap|CylinderAxle|Pin_|Bearing)/.test(o.name);
    });

    rigs.comb = makeRig('CombRig', combCenter);
    var toothHits = attachMatching(model, rigs.comb, function (o) {
      return /^(CombTooth_|CombPlate|CombClamp|CombScrew)/.test(o.name);
    });
    teeth = toothHits.filter(function (o) { return o.name.indexOf('CombTooth_') === 0; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
    teeth.forEach(function () { toothKick.push(0); });

    rigs.barrel = makeRig('BarrelRig', barrelCenter);
    attachMatching(model, rigs.barrel, function (o) {
      return /^(SpringBarrel|BarrelFaceRing|BarrelCenterScrew)/.test(o.name) || o.name === 'BarrelGreatWheel';
    });

    rigs.gov = makeRig('GovRig', govCenter);
    attachMatching(model, rigs.gov, function (o) {
      return ['GearIdler', 'GearGov', 'GovernorFan', 'GovBearingBlock', 'GovBearing', 'GovShaft'].indexOf(o.name) >= 0;
    });
    fanNode = rigs.gov.getObjectByName('GovernorFan');

    rigs.plate = makeRig('PlateRig', plateCenter);
    attachMatching(model, rigs.plate, function (o) { return /^(Bedplate|BedScrew)/.test(o.name); });

    // 摇柄总成（CrankPlate 留在盒身）
    crankRig = makeRig('CrankRig', crankCenter);
    attachMatching(model, crankRig, function (o) {
      return /^(CrankSArm|CrankGrip|CrankGripEnd|CrankShaft)/.test(o.name);
    });
    // 加大摇杆抓取区（透明交互代理，不改变模型外观）
    var hitGeo = new THREE.CylinderGeometry(0.20, 0.20, 1.05, 16);
    var hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    var crankHit = new THREE.Mesh(hitGeo, hitMat);
    crankHit.rotation.z = Math.PI / 2;
    crankHit.position.set(0.30, -0.22, -0.14);
    crankHit.name = 'CrankGrabProxy';
    crankRig.add(crankHit);

    // 盒盖铰链：清掉导出节点自带旋转，角度完全由 lidHinge 控制（0=合严，-1.78=102°）
    lidHinge = new THREE.Group();
    lidHinge.name = 'LidHinge';
    lidHinge.position.copy(lidCenter);
    scene.add(lidHinge);
    var lidNode = model.getObjectByName('LidPivot');
    if (lidNode) {
      lidHinge.attach(lidNode);
      lidNode.quaternion.identity();
      lidNode.rotation.set(0, 0, 0);
    }
    lidHinge.rotation.x = state.lidCurrent;

    // 金撑杆（cut2-web）：Blender 工程里已重建为两段铰接臂 + 锚点/关节球；
    // 网页运行时把每侧的导出骨段隐藏，改用一根始终连接「盒身底锚点 → 盖锚点」
    // 的金色连杆实时重定向，保证盒盖在 0–102° 任意角度撑杆都跟随、绝不穿盖。
    var stayMat = new THREE.MeshStandardMaterial({ color: 0xc9a24b, metalness: 1.0, roughness: 0.24 });
    ['L', 'R'].forEach(function (side) {
      var bAnchor = scene.getObjectByName('Stay' + side + '_BaseAnchor');
      var lAnchor = scene.getObjectByName('Stay' + side + '_LidAnchor');
      ['Stay' + side + '_Lower', 'Stay' + side + '_Upper', 'Stay' + side + '_Elbow']
        .forEach(function (n) { var o = scene.getObjectByName(n); if (o) o.visible = false; });
      if (bAnchor && lAnchor) {
        var B = new THREE.Vector3();
        bAnchor.getWorldPosition(B);
        var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 1, 14), stayMat);
        rod.castShadow = true;
        scene.add(rod);
        stays.push({ B: B, anchor: lAnchor, rod: rod });
      }
    });

    function collectGear(prefix, bucket) {
      var root = scene.getObjectByName(prefix);
      if (!root) return;
      root.traverse(function (o) { if (o.isMesh) gearSpinners[bucket].push(o); });
    }
    collectGear('BarrelGreatWheel', 'barrel');
    collectGear('GearIdler', 'idler');
    collectGear('GearGov', 'gov');

    model.traverse(function (o) {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
  }

  // 撑杆每帧重定向：单位 Y 圆柱拉伸到 B→盖锚点 T，任何盖角都保持连接
  var _stayT = new THREE.Vector3(), _stayDir = new THREE.Vector3(), _stayMid = new THREE.Vector3();
  function updateStays() {
    stays.forEach(function (s) {
      s.anchor.getWorldPosition(_stayT);
      _stayDir.copy(_stayT).sub(s.B);
      var len = Math.max(0.001, _stayDir.length());
      _stayDir.normalize();
      _stayMid.copy(s.B).add(_stayT).multiplyScalar(0.5);
      s.rod.position.copy(_stayMid);
      s.rod.scale.set(1, len, 1); // 圆柱原生轴为 Y、高 1
      s.rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), _stayDir);
    });
  }

  // ------------------------------------------------------------ 爆炸展开
  var EXPLODE_OFFSETS = {
    cyl: new THREE.Vector3(0, 0.95, -0.05),
    comb: new THREE.Vector3(0, 0.55, 0.95),
    barrel: new THREE.Vector3(-0.85, 0.55, -0.30),
    gov: new THREE.Vector3(0.85, 0.50, 0.35),
    plate: new THREE.Vector3(0, 1.15, 0), // 底板向上抬（修 cut1 下移被挡）
  };
  var basePositions = {};
  function applyExplode(e) {
    var s = e * e * (3 - 2 * e);
    var map = [[cylRig, 'cyl'], [rigs.comb, 'comb'], [rigs.barrel, 'barrel'],
    [rigs.gov, 'gov'], [rigs.plate, 'plate']];
    map.forEach(function (pair) {
      var rig = pair[0], key = pair[1];
      if (!rig) return;
      if (!basePositions[key]) basePositions[key] = rig.position.clone();
      rig.position.copy(basePositions[key]).addScaledVector(EXPLODE_OFFSETS[key], s);
    });
  }

  // ------------------------------------------------------------ 指针直接操作（摇杆 / 盒盖）
  var raycaster = new THREE.Raycaster();
  var pointer = new THREE.Vector2();
  var drag = null; // {mode:'crank'|'lid', lastAngle, spin0, startY, lid0}
  var crankPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);

  function setNDC(e) {
    var r = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
  }
  function crankPointerAngle(e) {
    setNDC(e);
    var p = new THREE.Vector3();
    crankPlane.constant = -crankRig.position.x; // 平面 x = 摇杆轴 X
    raycaster.ray.intersectPlane(crankPlane, p);
    return Math.atan2(p.y - crankRig.position.y, p.z - crankRig.position.z);
  }
  function pickInteractive(e) {
    setNDC(e);
    var crankHits = crankRig ? raycaster.intersectObject(crankRig, true) : [];
    if (crankHits.length) return 'crank';
    if (lidHinge) {
      var lidHits = raycaster.intersectObject(lidHinge, true);
      if (lidHits.length) return 'lid';
    }
    return null;
  }
  function wrapDelta(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }

  var dom = renderer.domElement;
  dom.style.touchAction = 'none';
  dom.addEventListener('pointerdown', function (e) {
    var kind = pickInteractive(e);
    if (!kind) return; // 交给 OrbitControls 转视角
    controls.enabled = false;
    if (kind === 'crank') {
      if (state.soundOn && actx && actx.state === 'suspended') actx.resume();
      drag = { mode: 'crank', lastAngle: crankPointerAngle(e), spin0: spinAngle };
      dom.style.cursor = 'grabbing';
    } else {
      drag = { mode: 'lid', startY: e.clientY, lid0: state.lidTarget };
      dom.style.cursor = 'ns-resize';
    }
    try { dom.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  }, { capture: true });

  dom.addEventListener('pointermove', function (e) {
    if (!drag) {
      // 悬停反馈
      var kind = pickInteractive(e);
      dom.style.cursor = kind === 'crank' ? 'grab' : (kind === 'lid' ? 'ns-resize' : '');
      return;
    }
    if (drag.mode === 'crank') {
      var a = crankPointerAngle(e);
      var d = wrapDelta(a - drag.lastAngle);
      drag.lastAngle = a;
      spinAngle += d; // 直接手摇：转多少机构走多少，并触发针-齿与声音
      state.autoPlay = false;
      syncPlayButton();
    } else {
      var dy = e.clientY - drag.startY;
      // 向下拖 dy>0 -> 角度增大 -> 合盖（0）；向上拖 -> 开（-1.78）
      var lid = Math.min(0, Math.max(-1.78, drag.lid0 + dy * 0.0062));
      state.lidTarget = lid;
      state.lidCurrent = lid;
      lidHinge.rotation.x = lid;
      var slider = document.getElementById('lid-angle');
      var deg = Math.round(-lid * 180 / Math.PI);
      if (slider) slider.value = String(deg);
      var lv = document.getElementById('lid-value');
      if (lv) lv.textContent = deg + '°';
    }
    e.preventDefault();
  }, { capture: true });

  function endDrag(e) {
    if (drag) { drag = null; controls.enabled = true; dom.style.cursor = ''; }
    try { dom.releasePointerCapture(e.pointerId); } catch (err) {}
  }
  dom.addEventListener('pointerup', endDrag);
  dom.addEventListener('pointercancel', endDrag);

  // ------------------------------------------------------------ UI
  function syncPlayButton() {
    var btn = document.getElementById('btn-play');
    if (btn) {
      btn.classList.toggle('active', state.autoPlay);
      btn.textContent = state.autoPlay ? '⏸ 暂停自动' : '▶ 自动演奏';
    }
  }
  function bindUI() {
    var btnSound = document.getElementById('btn-sound');
    var btnPlay = document.getElementById('btn-play');
    var btnRotate = document.getElementById('btn-rotate');
    var btnExplode = document.getElementById('btn-explode');
    var lid = document.getElementById('lid-angle');
    var lidVal = document.getElementById('lid-value');
    var speed = document.getElementById('speed');
    var speedVal = document.getElementById('speed-value');
    var btnReset = document.getElementById('btn-reset');

    btnSound.addEventListener('click', function () { setSound(!state.soundOn); });
    btnPlay.addEventListener('click', function () {
      state.autoPlay = !state.autoPlay;
      syncPlayButton();
    });
    btnRotate.addEventListener('click', function () {
      controls.autoRotate = !controls.autoRotate;
      btnRotate.classList.toggle('active', controls.autoRotate);
    });
    function openLid() {
      state.lidTarget = -THREE.MathUtils.degToRad(102);
      var slider = document.getElementById('lid-angle');
      var lidVal = document.getElementById('lid-value');
      if (slider) slider.value = '102';
      if (lidVal) lidVal.textContent = '102°';
    }
    btnExplode.addEventListener('click', function () {
      var turningOn = state.explodeTarget < 0.5;
      state.explodeTarget = turningOn ? 1 : 0;
      btnExplode.classList.toggle('active', turningOn);
      if (turningOn) openLid(); // 爆炸需要开盖，避免零件穿过闭合盒盖
    });
    if (state.explodeTarget > 0.5) btnExplode.classList.add('active');
    lid.addEventListener('input', function () {
      var deg = parseInt(lid.value, 10);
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
    syncPlayButton();
  }

  // ------------------------------------------------------------ 针触发：声音 + 对应齿弹跳
  function updatePins(dt, t) {
    for (var i = 0; i < PIN_DATA.length; i++) {
      var p = PIN_DATA[i];
      var c = Math.floor((spinAngle + p.a - TRIG_ANGLE) / TAU);
      if (c !== lastCycle[i]) {
        lastCycle[i] = c;
        playNote(p.m, 0.8);
        if (typeof p.t === 'number' && teeth[p.t]) toothKick[p.t] = 1;
      }
    }
    for (var j = 0; j < teeth.length; j++) {
      toothKick[j] *= Math.exp(-dt * 15);
      if (teeth[j]) {
        teeth[j].rotation.x = toothKick[j] * 0.06 * Math.sin(t * 42 + j * 1.3);
      }
    }
  }

  // ------------------------------------------------------------ 主循环
  var clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);
    var t = clock.elapsedTime;

    if (state.autoPlay && !drag) {
      spinAngle += dt * (TAU / PHRASE_SECONDS) * state.speed;
    }

    if (cylRig) cylRig.rotation.x = spinAngle;
    if (crankRig && (!drag || drag.mode !== 'crank')) crankRig.rotation.x = spinAngle;

    var barrelA = -spinAngle * (16 / 30);
    var idlerA = -spinAngle * (18 / 12);
    var govA = -idlerA * (12 / 8);
    gearSpinners.barrel.forEach(function (m) { m.rotation.z = barrelA; });
    gearSpinners.idler.forEach(function (m) { m.rotation.z = idlerA; });
    gearSpinners.gov.forEach(function (m) { m.rotation.z = govA; });
    if (fanNode) fanNode.rotation.x = govA;

    updatePins(dt, t);

    // 爆炸 / 盒盖平滑
    state.explode += (state.explodeTarget - state.explode) * Math.min(1, dt * 5.5);
    applyExplode(state.explode);
    state.lidCurrent += (state.lidTarget - state.lidCurrent) * Math.min(1, dt * 7);
    if (lidHinge) {
      lidHinge.rotation.x = state.lidCurrent;
      renderer.shadowMap.needsUpdate = true;
    }
    updateStays();

    controls.update();
    renderer.render(scene, camera);
  }

  // ------------------------------------------------------------ 启动
  function showError(msg) {
    var box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:30px;background:#140d08;color:#ffd9a8;font:14px/1.7 sans-serif;text-align:center';
    box.innerHTML = '<div><b>模型加载失败</b><br/>' + msg +
      '<br/><br/>可在项目目录执行 <code>python3 -m http.server 8765</code> 后访问 ' +
      '<code>http://localhost:8765/web/</code></div>';
    document.body.appendChild(box);
    var loading = document.getElementById('loading');
    if (loading) loading.classList.add('hidden');
  }

  try {
    if (!window.MUSICBOX_GLB_B64) throw new Error('缺少 musicbox_model.js（内嵌 GLB）');
    var binary = Uint8Array.from(atob(window.MUSICBOX_GLB_B64), function (c) { return c.charCodeAt(0); });
    new THREE.GLTFLoader().parse(binary.buffer, '', function (gltf) {
      var model = gltf.scene;
      model.name = 'MusicBoxGLB';
      scene.add(model);
      polishMaterials(model);
      buildRigging(model);
      bindUI();
      animate();
      var loading = document.getElementById('loading');
      if (loading) loading.classList.add('hidden');
      setTimeout(function () { if (loading) loading.style.display = 'none'; }, 600);

      // 自动化/自测钩子（Puppeteer 与人工控制台可用）
      window.__MB = {
        scene: scene, camera: camera, renderer: renderer, controls: controls, state: state,
        get spin() { return spinAngle; },
        setSpin: function (v) { spinAngle = v; },
        lidDeg: function () { return -state.lidCurrent * 180 / Math.PI; },
        setLidDeg: function (d) {
          state.lidTarget = -THREE.MathUtils.degToRad(d);
          state.lidCurrent = state.lidTarget;
          if (lidHinge) lidHinge.rotation.x = state.lidCurrent;
          var slider = document.getElementById('lid-angle');
          if (slider) slider.value = String(d);
          var lv = document.getElementById('lid-value');
          if (lv) lv.textContent = Math.round(d) + '°';
        },
        crankDelta: function (d) { spinAngle += d; },
        sound: setSound,
        audioState: function () { return { on: state.soundOn, ctx: actx ? actx.state : null }; },
      };
    }, function (err) { showError((err && err.message) ? err.message : String(err)); });
  } catch (err) {
    showError((err && err.message) ? err.message : String(err));
  }
})();
