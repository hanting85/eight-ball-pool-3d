import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  APRON_HEIGHT,
  BALL_D,
  BALL_DEFS,
  BALL_R,
  CORNER_GAP,
  CUSHION_WIDTH,
  HALF_H,
  HALF_W,
  HEADSTRING_X,
  LEG_HEIGHT,
  PLAY_H,
  PLAY_W,
  POCKETS,
  RAIL_HEIGHT,
  RAIL_WIDTH,
  SIDE_GAP,
  SLATE_THICKNESS,
} from './constants.js';
import {
  createBallTexture,
  createBrushedMetalTextures,
  createChalkTopTexture,
  createChalkWrapperTexture,
  createContactShadowTexture,
  createCueForearmTexture,
  createCushionClothTextures,
  createDiamondInlayTexture,
  createFeltTextures,
  createFloorTextures,
  createLeatherTextures,
  createLinenWrapTexture,
  createMapleShaftTexture,
  createNameplateTexture,
  createPocketWellTexture,
  createPosterTexture,
  createRugTexture,
  createScrewHeadTexture,
  createWoodTextures,
} from './textures.js';

const FLOOR_Y = -(SLATE_THICKNESS + APRON_HEIGHT + LEG_HEIGHT);

// Helper: extrude a 2D shape authored in (worldX, worldZ) vertically from y = yBot to y = yTop.
function extrudeXZ(shape, yBot, yTop, bevel = null) {
  const height = yTop - yBot;
  const opts = {
    depth: height,
    bevelEnabled: Boolean(bevel),
  };
  if (bevel) {
    opts.bevelThickness = bevel.thickness ?? 0.005;
    opts.bevelSize = bevel.size ?? 0.005;
    opts.bevelSegments = bevel.segments ?? 3;
    opts.curveSegments = bevel.curveSegments ?? 24;
  } else {
    opts.curveSegments = 24;
  }
  const geo = new THREE.ExtrudeGeometry(shape, opts);
  // Rotate +90° around X: (sx, sy, sz) -> (sx, -sz, sy) so (sx, sy) === (worldX, worldZ)!
  geo.rotateX(Math.PI / 2);
  geo.translate(0, yTop, 0);
  return geo;
}

// Helper: create planar UVs mapped strictly to a world XZ bounding box so grain & felt align seamlessly.
function applyPlanarXZUVs(geo, minX, maxX, minZ, maxZ) {
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  const w = maxX - minX || 1;
  const h = maxZ - minZ || 1;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uvs[i * 2] = (x - minX) / w;
    uvs[i * 2 + 1] = 1 - (z - minZ) / h;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

export class PoolScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c0e11');
    this.scene.fog = new THREE.FogExp2('#0d0f12', 0.026);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 35);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0.02, 0);
    this.controls.minDistance = 0.9;
    this.controls.maxDistance = 5.6;
    this.controls.maxPolarAngle = Math.PI * 0.455;
    this.controls.minPolarAngle = 0.04;
    this.controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };

    this.camPreset = 'broadcast';
    this.camLerp = 0;
    this.camDesiredPos = new THREE.Vector3();
    this.camDesiredTarget = new THREE.Vector3();

    this.raycaster = new THREE.Raycaster();
    this.feltPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL_R);

    this.ballMeshes = new Map();
    this.ballShadows = new Map();
    this.particles = [];
    this.cueGroup = null;
    this.cueStrikeAnim = { active: false, t: 0, startPull: 0 };

    // Shared procedural PBR textures
    this.woodTexSet = createWoodTextures(1, 1);
    this.feltTexSet = createFeltTextures();
    this.cushionTexSet = createCushionClothTextures();
    this.floorTexSet = createFloorTextures();
    this.contactShadowTex = createContactShadowTexture();

    this._buildEnvironmentMap();
    this._buildLighting();
    this._buildRoom();
    this._buildTable();
    this._buildProps();
    this._buildCueStick();
    this._buildAimGuides();
    this._buildPlacementRing();
    this._buildBalls();
    this.resize();
    this.setCameraPreset('broadcast', null, 0, true);
  }

  _buildEnvironmentMap() {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#131110');

    const wallMat = new THREE.MeshBasicMaterial({ color: '#261d17', side: THREE.BackSide });
    envScene.add(new THREE.Mesh(new THREE.BoxGeometry(14, 7, 10), wallMat));

    const greenBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 5),
      new THREE.MeshBasicMaterial({ color: '#14445e' })
    );
    greenBounce.rotation.x = -Math.PI / 2;
    greenBounce.position.y = -2.2;
    envScene.add(greenBounce);

    // Balanced overhead softbox (rich glossy ball reflections WITHOUT blowing chrome to flat white!)
    const softboxMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.85, 1.72, 1.48) });
    const boxMain = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.2), softboxMat);
    boxMain.rotation.x = Math.PI / 2;
    boxMain.position.set(0, 3.1, 0);
    envScene.add(boxMain);

    const sconceMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.05, 0.65) });
    [-6.6, 6.6].forEach((x) => {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.85), sconceMat);
      s.position.set(x, 1.3, 0);
      s.lookAt(0, 1.0, 0);
      envScene.add(s);
    });

    const coolMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 0.65, 1.0) });
    const coolStrip = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 1.2), coolMat);
    coolStrip.position.set(0, 1.8, -4.7);
    envScene.add(coolStrip);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const rt = pmrem.fromScene(envScene, 0.045);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.58;
    pmrem.dispose();
  }

  _buildLighting() {
    const hemi = new THREE.HemisphereLight('#c4d4ee', '#2b1c12', 0.28);
    this.scene.add(hemi);

    // Focused overhead tournament SpotLight (balanced so Simonis emerald stays lush, not mint!)
    const mainSpot = new THREE.SpotLight('#ffefd1', 8.6, 10, Math.PI * 0.44, 0.62, 1.35);
    mainSpot.position.set(0.0, 2.38, 0.12);
    mainSpot.target.position.set(0, 0, 0);
    mainSpot.castShadow = true;
    mainSpot.shadow.mapSize.set(2048, 2048);
    mainSpot.shadow.camera.near = 0.8;
    mainSpot.shadow.camera.far = 5.5;
    mainSpot.shadow.bias = -0.00018;
    mainSpot.shadow.normalBias = 0.022;
    mainSpot.shadow.radius = 2.8;
    this.scene.add(mainSpot);
    this.scene.add(mainSpot.target);

    // Subtle warm dual point fill matching chandelier diffuser
    [-0.82, 0.82].forEach((x) => {
      const tube = new THREE.PointLight('#ffe8be', 1.65, 6.2, 1.6);
      tube.position.set(x, 1.25, 0);
      this.scene.add(tube);
    });

    // Subtle cool back rim to separate dark walnut rails from room walls
    const rim = new THREE.DirectionalLight('#7ca4dc', 0.36);
    rim.position.set(-3.2, 2.4, -3.5);
    this.scene.add(rim);

    // Subtle warm floor bounce lifting the walnut apron & sculpted legs out of crushed black
    const skirtBounce = new THREE.PointLight('#d89c62', 1.25, 6.5, 1.5);
    skirtBounce.position.set(-1.6, -0.55, 1.85);
    this.scene.add(skirtBounce);
  }

  _buildRoom() {
    const room = new THREE.Group();

    const floorMat = new THREE.MeshStandardMaterial({
      map: this.floorTexSet.map,
      bumpMap: this.floorTexSet.bumpMap,
      bumpScale: 0.008,
      roughnessMap: this.floorTexSet.roughnessMap,
      roughness: 0.86,
      metalness: 0.05,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 10), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    floor.receiveShadow = true;
    room.add(floor);

    const rugMat = new THREE.MeshStandardMaterial({
      map: createRugTexture(),
      roughness: 0.96,
      metalness: 0.0,
    });
    const rug = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.009, 3.25), rugMat);
    rug.position.y = FLOOR_Y + 0.0045;
    rug.receiveShadow = true;
    room.add(rug);

    const wallW = 12.2;
    const wallD = 8.4;
    const wallH = 3.9;
    const wainscotH = 1.15;

    const plasterMat = new THREE.MeshStandardMaterial({
      color: '#1b2021',
      roughness: 0.94,
      metalness: 0.02,
    });
    const wainscotMat = new THREE.MeshStandardMaterial({
      map: this.woodTexSet.map,
      bumpMap: this.woodTexSet.bumpMap,
      bumpScale: 0.006,
      color: '#886855',
      roughness: 0.68,
      metalness: 0.04,
    });
    const moldingMat = new THREE.MeshStandardMaterial({
      color: '#2b1b12',
      roughness: 0.52,
      metalness: 0.06,
    });

    const addWall = (w, x, z, rotY) => {
      const wg = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.PlaneGeometry(w, wallH - wainscotH), plasterMat);
      upper.position.y = FLOOR_Y + wainscotH + (wallH - wainscotH) / 2;
      wg.add(upper);

      const lower = new THREE.Mesh(new THREE.PlaneGeometry(w, wainscotH), wainscotMat);
      lower.position.y = FLOOR_Y + wainscotH / 2;
      wg.add(lower);

      const chairRail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.075, 0.055), moldingMat);
      chairRail.position.set(0, FLOOR_Y + wainscotH, 0.02);
      wg.add(chairRail);

      const baseboard = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, 0.045), moldingMat);
      baseboard.position.set(0, FLOOR_Y + 0.07, 0.02);
      wg.add(baseboard);

      wg.position.set(x, 0, z);
      wg.rotation.y = rotY;
      room.add(wg);
    };

    addWall(wallW, 0, -wallD / 2, 0);
    addWall(wallW, 0, wallD / 2, Math.PI);
    addWall(wallD, -wallW / 2, 0, Math.PI / 2);
    addWall(wallD, wallW / 2, 0, -Math.PI / 2);

    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(wallW, wallD),
      new THREE.MeshStandardMaterial({ color: '#101214', roughness: 0.95 })
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = FLOOR_Y + wallH;
    room.add(ceil);

    // Framed vintage billiard posters on back wall & foot wall (visible in Cue view!)
    const frameMat = new THREE.MeshStandardMaterial({ color: '#1c120d', roughness: 0.42 });
    const addPoster = (x, y, z, rotY, variant) => {
      const f = new THREE.Group();
      const border = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.08, 0.035), frameMat);
      f.add(border);
      const art = new THREE.Mesh(
        new THREE.PlaneGeometry(0.74, 0.98),
        new THREE.MeshStandardMaterial({ map: createPosterTexture(variant), roughness: 0.55 })
      );
      art.position.z = 0.02;
      f.add(art);
      f.position.set(x, y, z);
      f.rotation.y = rotY;
      room.add(f);
    };
    addPoster(-2.15, FLOOR_Y + 2.08, -wallD / 2 + 0.03, 0, 0);
    addPoster(2.15, FLOOR_Y + 2.08, -wallD / 2 + 0.03, 0, 1);
    // Foot wall posters (illuminates Cue aim view backdrop!)
    addPoster(wallW / 2 - 0.03, FLOOR_Y + 1.85, -1.4, -Math.PI / 2, 0);
    addPoster(wallW / 2 - 0.03, FLOOR_Y + 1.85, 1.4, -Math.PI / 2, 1);

    // Warm antique-brass wall sconces on back wall AND foot wall
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#be9a58',
      roughness: 0.34,
      metalness: 0.85,
    });
    const sconceBulbMat = new THREE.MeshStandardMaterial({
      color: '#ffefcf',
      emissive: '#ffd28e',
      emissiveIntensity: 1.9,
    });
    const addSconce = (x, y, z, rotY) => {
      const sGroup = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 16), brassMat);
      plate.rotation.x = Math.PI / 2;
      sGroup.add(plate);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 0.16, 16), sconceBulbMat);
      shade.position.set(0, 0.08, 0.09);
      sGroup.add(shade);
      sGroup.position.set(x, y, z);
      sGroup.rotation.y = rotY;
      room.add(sGroup);

      const sLight = new THREE.PointLight('#ffc87c', 2.1, 6.2, 1.7);
      sLight.position.set(
        x + Math.sin(rotY) * 0.42,
        y + 0.05,
        z + Math.cos(rotY) * 0.42
      );
      room.add(sLight);
    };
    addSconce(-3.6, FLOOR_Y + 2.0, -wallD / 2 + 0.03, 0);
    addSconce(3.6, FLOOR_Y + 2.0, -wallD / 2 + 0.03, 0);
    addSconce(wallW / 2 - 0.03, FLOOR_Y + 1.85, 0, -Math.PI / 2);

    this.scene.add(room);

    // Overhead hanging chandelier mesh removed per user request so top/orbit views are 100% unobstructed.
    // (Lighting SpotLight + dual warm PointLights + PMREM softbox reflections remain active!)
  }

  _buildTable() {
    const table = new THREE.Group();

    const feltMat = new THREE.MeshPhysicalMaterial({
      map: this.feltTexSet.map,
      bumpMap: this.feltTexSet.bumpMap,
      bumpScale: 0.0022,
      roughnessMap: this.feltTexSet.roughnessMap,
      roughness: 0.90,
      metalness: 0.0,
      sheen: 0.34,
      sheenRoughness: 0.88,
      sheenColor: new THREE.Color('#5fb2d6'),
    });

    const cushionMat = new THREE.MeshPhysicalMaterial({
      map: this.cushionTexSet.map,
      bumpMap: this.cushionTexSet.bumpMap,
      bumpScale: 0.0022,
      roughness: 0.88,
      metalness: 0.0,
      sheen: 0.34,
      sheenRoughness: 0.86,
      sheenColor: new THREE.Color('#56a9cc'),
    });

    const facingMat = new THREE.MeshStandardMaterial({
      color: '#181a1b',
      roughness: 0.78,
      metalness: 0.05,
    });

    const woodMat = new THREE.MeshPhysicalMaterial({
      map: this.woodTexSet.map,
      bumpMap: this.woodTexSet.bumpMap,
      bumpScale: 0.0034,
      roughnessMap: this.woodTexSet.roughnessMap,
      roughness: 0.62,
      metalness: 0.02,
      clearcoat: 0.18,
      clearcoatRoughness: 0.36,
    });

    const slateTrimMat = new THREE.MeshStandardMaterial({
      color: '#1a1c1f',
      roughness: 0.46,
      metalness: 0.56,
    });

    // Satin brushed gunmetal-chrome pocket castings (shows crisp CNC grain & screws, never blows out!)
    const brushedTex = createBrushedMetalTextures();
    const bronzeCastingMat = new THREE.MeshStandardMaterial({
      color: '#8b95a0',
      bumpMap: brushedTex.bumpMap,
      bumpScale: 0.0018,
      roughnessMap: brushedTex.roughnessMap,
      roughness: 0.92,
      metalness: 0.84,
    });

    // Pebbled dark grain leather for pocket throats, liners & boots
    const leatherTex = createLeatherTextures();
    const leatherMat = new THREE.MeshStandardMaterial({
      map: leatherTex.map,
      bumpMap: leatherTex.bumpMap,
      bumpScale: 0.0032,
      roughnessMap: leatherTex.roughnessMap,
      roughness: 0.9,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });

    // Mother-of-pearl iridescent diamond sight + dark routed bezel
    const pearlMat = new THREE.MeshPhysicalMaterial({
      map: createDiamondInlayTexture(),
      roughness: 0.14,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      iridescence: 0.65,
      iridescenceIOR: 1.4,
    });
    const bezelMat = new THREE.MeshStandardMaterial({ color: '#1b1110', roughness: 0.7 });

    // Vertical depth gradient for realistic deep pocket drop-wells
    const wellTex = createPocketWellTexture();
    const deepWellWallMat = new THREE.MeshBasicMaterial({
      map: wellTex,
      side: THREE.DoubleSide,
    });
    const deepWellBottomMat = new THREE.MeshBasicMaterial({
      color: '#030304',
      side: THREE.DoubleSide,
    });

    // Outer table bounds matching rail geometry EXACTLY
    const railInnerBackX = HALF_W + CUSHION_WIDTH; // 1.345
    const railInnerBackZ = HALF_H + CUSHION_WIDTH; // 0.695
    const railOuterW = RAIL_WIDTH - CUSHION_WIDTH * 0.1; // 0.1305
    const X_OUT = railInnerBackX + railOuterW; // 1.4755
    const Z_OUT = railInnerBackZ + railOuterW; // 0.8255

    // -------------------------------------------------------------------------
    // 1. REAL CUT-OUT SLATE & FELT BED (outer edge strictly encloses ALL 6 holes -> ZERO triangulation artifacts!)
    // -------------------------------------------------------------------------
    const bedShape = new THREE.Shape();
    bedShape.moveTo(-X_OUT + 0.01, -Z_OUT + 0.01);
    bedShape.lineTo(X_OUT - 0.01, -Z_OUT + 0.01);
    bedShape.lineTo(X_OUT - 0.01, Z_OUT - 0.01);
    bedShape.lineTo(-X_OUT + 0.01, Z_OUT - 0.01);
    bedShape.closePath();

    // Punch EXACT circular holes strictly inside bedShape for every single pocket!
    for (const pk of POCKETS) {
      const hole = new THREE.Path();
      hole.absarc(pk.x, pk.z, pk.rimR, 0, Math.PI * 2, true);
      bedShape.holes.push(hole);
    }

    const bedGeo = extrudeXZ(bedShape, -0.022, 0.0);
    // Planar UVs aligned 1:1 to PLAY_W x PLAY_H so headstring & foot-spot sticker are EXACT!
    applyPlanarXZUVs(bedGeo, -HALF_W, HALF_W, -HALF_H, HALF_H);
    // Material array: [top/bottom felt, vertical edge dark slate] -> NO blue felt peeking under chrome!
    const feltMesh = new THREE.Mesh(bedGeo, [feltMat, slateTrimMat]);
    feltMesh.receiveShadow = true;
    table.add(feltMesh);

    // -------------------------------------------------------------------------
    // 2. DARK SLATE FRAME & DEEP MAHOGANY APRON (also clear of pocket wells)
    // -------------------------------------------------------------------------
    const slateShape = new THREE.Shape();
    slateShape.moveTo(-X_OUT - 0.012, -Z_OUT - 0.012);
    slateShape.lineTo(X_OUT + 0.012, -Z_OUT - 0.012);
    slateShape.lineTo(X_OUT + 0.012, Z_OUT + 0.012);
    slateShape.lineTo(-X_OUT - 0.012, Z_OUT + 0.012);
    slateShape.closePath();
    for (const pk of POCKETS) {
      const hole = new THREE.Path();
      hole.absarc(pk.x, pk.z, pk.rimR * 1.01, 0, Math.PI * 2, true);
      slateShape.holes.push(hole);
    }
    const slateMesh = new THREE.Mesh(extrudeXZ(slateShape, -SLATE_THICKNESS, -0.021), slateTrimMat);
    slateMesh.castShadow = true;
    slateMesh.receiveShadow = true;
    table.add(slateMesh);

    // Routed bronze pinstripe trim
    const skirtTrim = new THREE.Mesh(
      new THREE.BoxGeometry(X_OUT * 2 - 0.02, 0.015, Z_OUT * 2 - 0.02),
      bronzeCastingMat
    );
    skirtTrim.position.y = -SLATE_THICKNESS - 0.006;
    table.add(skirtTrim);

    // Deep mahogany apron skirt
    const apronW = X_OUT * 2 - 0.06;
    const apronH = Z_OUT * 2 - 0.06;
    const apron = new THREE.Mesh(new THREE.BoxGeometry(apronW, APRON_HEIGHT, apronH), woodMat);
    apron.position.y = -SLATE_THICKNESS - APRON_HEIGHT / 2 - 0.01;
    apron.castShadow = true;
    apron.receiveShadow = true;
    table.add(apron);

    const bottomTrim = new THREE.Mesh(
      new THREE.BoxGeometry(apronW + 0.016, 0.014, apronH + 0.016),
      bronzeCastingMat
    );
    bottomTrim.position.y = -SLATE_THICKNESS - APRON_HEIGHT - 0.008;
    table.add(bottomTrim);

    // Engraved satin-chrome head-apron nameplate plaque
    const plaqueMat = new THREE.MeshStandardMaterial({
      map: createNameplateTexture(),
      roughness: 0.34,
      metalness: 0.78,
    });
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.052, 0.25), plaqueMat);
    plaque.position.set(-apronW / 2 - 0.004, -SLATE_THICKNESS - APRON_HEIGHT / 2, 0);
    table.add(plaque);

    // Sleek satin-chrome corner skirt brackets framing the mahogany apron corners
    [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ].forEach(([sx, sz]) => {
      const brk = new THREE.Mesh(new THREE.BoxGeometry(0.055, APRON_HEIGHT + 0.012, 0.055), bronzeCastingMat);
      brk.position.set(sx * (apronW / 2 - 0.015), -SLATE_THICKNESS - APRON_HEIGHT / 2 - 0.008, sz * (apronH / 2 - 0.015));
      table.add(brk);
    });

    // -------------------------------------------------------------------------
    // 3. MITERED K-66 CUSHIONS WITH ANGLED POCKET JAWS + BLACK RUBBER FACINGS!
    // -------------------------------------------------------------------------
    const ch = RAIL_HEIGHT - 0.003; // Flush with beveled cherry-mahogany rail top (no sunken shadow trench!)
    const noseY = BALL_R * 1.26; // regulation nose height (~0.63 * BALL_D)

    // Build a trapezoid cushion quad in XZ plane extruded vertically, sloping from nose to back,
    // with EXACT 5-point K-66 angled pocket-facing caps (zero protruding black flags!)
    const buildMiteredCushionX = (xStart, xEnd, zNose, signZ, jawStartAng, jawEndAng) => {
      const zBack = zNose + signZ * (CUSHION_WIDTH + 0.005); // tucked cleanly into cherry rail!
      const xStartBack = xStart - jawStartAng;
      const xEndBack = xEnd + jawEndAng;

      const topZ = zNose + signZ * 0.004;
      const botZ = zNose + signZ * 0.017;
      const positions = [];
      const uvs = [];
      const pushQuad = (a, b, c, d, uScale = 1) => {
        positions.push(...a, ...b, ...c, ...a, ...c, ...d);
        uvs.push(0, 0, uScale, 0, uScale, 1, 0, 0, uScale, 1, 0, 1);
      };

      const L_nose = [xStart, noseY, zNose];
      const R_nose = [xEnd, noseY, zNose];
      const L_top = [xStart, ch, topZ];
      const R_top = [xEnd, ch, topZ];
      const L_topB = [xStartBack, ch, zBack];
      const R_topB = [xEndBack, ch, zBack];
      const L_bot = [xStart, 0.0, botZ];
      const R_bot = [xEnd, 0.0, botZ];
      const L_botB = [xStartBack, 0.0, zBack];
      const R_botB = [xEndBack, 0.0, zBack];

      const uLen = Math.abs(xEnd - xStart) * 1.6;
      if (signZ < 0) {
        // Top rail (facing +Z, top +Y) — exact right-hand outward winding!
        pushQuad(L_top, R_top, R_topB, L_topB, uLen);
        pushQuad(L_nose, R_nose, R_top, L_top, uLen);
        pushQuad(L_bot, R_bot, R_nose, L_nose, uLen);
      } else {
        // Bottom rail (facing -Z, top +Y) — exact right-hand outward winding!
        pushQuad(R_top, L_top, L_topB, R_topB, uLen);
        pushQuad(R_nose, L_nose, L_top, R_top, uLen);
        pushQuad(R_bot, L_bot, L_nose, R_nose, uLen);
      }

      // Slight double-sided material safety + crisp outward normals
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, cushionMat);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      table.add(mesh);

      // EXACT K-66 sloped pocket-jaw leather facing cap (ZERO rectangular stick-up!)
      const addFacing = (pBot, pBotB, pTopB, pTop, pNose) => {
        const fPos = [
          ...pBot, ...pBotB, ...pTopB,
          ...pBot, ...pTopB, ...pTop,
          ...pBot, ...pTop, ...pNose,
        ];
        const fGeo = new THREE.BufferGeometry();
        fGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
        fGeo.computeVertexNormals();
        const fm = new THREE.Mesh(fGeo, facingMat);
        fm.material.side = THREE.DoubleSide;
        table.add(fm);
      };
      addFacing(L_bot, L_botB, L_topB, L_top, L_nose);
      addFacing(R_bot, R_botB, R_topB, R_top, R_nose);
    };

    const buildMiteredCushionZ = (zStart, zEnd, xNose, signX, jawStartAng, jawEndAng) => {
      const xBack = xNose + signX * (CUSHION_WIDTH + 0.005); // tucked cleanly into cherry rail!
      const zStartBack = zStart - jawStartAng;
      const zEndBack = zEnd + jawEndAng;
      const topX = xNose + signX * 0.004;
      const botX = xNose + signX * 0.017;
      const positions = [];
      const uvs = [];
      const pushQuad = (a, b, c, d, uScale = 1) => {
        positions.push(...a, ...b, ...c, ...a, ...c, ...d);
        uvs.push(0, 0, uScale, 0, uScale, 1, 0, 0, uScale, 1, 0, 1);
      };

      const T_nose = [xNose, noseY, zStart];
      const B_nose = [xNose, noseY, zEnd];
      const T_top = [topX, ch, zStart];
      const B_top = [topX, ch, zEnd];
      const T_topB = [xBack, ch, zStartBack];
      const B_topB = [xBack, ch, zEndBack];
      const T_bot = [botX, 0.0, zStart];
      const B_bot = [botX, 0.0, zEnd];
      const T_botB = [xBack, 0.0, zStartBack];
      const B_botB = [xBack, 0.0, zEndBack];

      const uLen = Math.abs(zEnd - zStart) * 1.6;
      if (signX > 0) {
        // Right rail (facing -X, top +Y) — exact right-hand outward winding!
        pushQuad(T_top, B_top, B_topB, T_topB, uLen);
        pushQuad(T_nose, B_nose, B_top, T_top, uLen);
        pushQuad(T_bot, B_bot, B_nose, T_nose, uLen);
      } else {
        // Left rail (facing +X, top +Y) — exact right-hand outward winding!
        pushQuad(B_top, T_top, T_topB, B_topB, uLen);
        pushQuad(B_nose, T_nose, T_top, B_top, uLen);
        pushQuad(B_bot, T_bot, T_nose, B_nose, uLen);
      }

      // Slight double-sided material safety + crisp outward normals
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, cushionMat);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      table.add(mesh);

      const addFacing = (pBot, pBotB, pTopB, pTop, pNose) => {
        const fPos = [
          ...pBot, ...pBotB, ...pTopB,
          ...pBot, ...pTopB, ...pTop,
          ...pBot, ...pTop, ...pNose,
        ];
        const fGeo = new THREE.BufferGeometry();
        fGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
        fGeo.computeVertexNormals();
        const fm = new THREE.Mesh(fGeo, facingMat);
        fm.material.side = THREE.DoubleSide;
        table.add(fm);
      };
      addFacing(T_bot, T_botB, T_topB, T_top, T_nose);
      addFacing(B_bot, B_botB, B_topB, B_top, B_nose);
    };

    // EXACT sub-millimeter pocket jaw flare math so blue cushion jaw ends meet chrome castings at 0.000m gap!
    const CORNER_RCast = POCKETS[0].rimR + 0.003; // 0.075
    const SIDE_RCast = POCKETS[1].rimR + 0.0032; // 0.0712
    const cornerDz = railInnerBackZ - Math.abs(POCKETS[0].z); // 0.033
    const sideDz = railInnerBackZ - Math.abs(POCKETS[1].z); // 0.013
    const cornerHitBackX = Math.abs(POCKETS[0].x) - Math.sqrt(Math.max(0.0001, CORNER_RCast * CORNER_RCast - cornerDz * cornerDz)); // 1.2446
    const sideHitBackX = Math.sqrt(Math.max(0.0001, SIDE_RCast * SIDE_RCast - sideDz * sideDz)); // 0.0700

    const CORNER_FLARE = cornerHitBackX - (HALF_W - CORNER_GAP); // exact match on both X & Z!
    const SIDE_FLARE = sideHitBackX - SIDE_GAP; // exact match on both side pockets!
    buildMiteredCushionX(-HALF_W + CORNER_GAP, -SIDE_GAP, -HALF_H, -1, CORNER_FLARE, SIDE_FLARE);
    buildMiteredCushionX(SIDE_GAP, HALF_W - CORNER_GAP, -HALF_H, -1, SIDE_FLARE, CORNER_FLARE);
    buildMiteredCushionX(-HALF_W + CORNER_GAP, -SIDE_GAP, HALF_H, 1, CORNER_FLARE, SIDE_FLARE);
    buildMiteredCushionX(SIDE_GAP, HALF_W - CORNER_GAP, HALF_H, 1, SIDE_FLARE, CORNER_FLARE);
    buildMiteredCushionZ(-HALF_H + CORNER_GAP, HALF_H - CORNER_GAP, -HALF_W, -1, CORNER_FLARE, CORNER_FLARE);
    buildMiteredCushionZ(-HALF_H + CORNER_GAP, HALF_H - CORNER_GAP, HALF_W, 1, CORNER_FLARE, CORNER_FLARE);

    // 4. BEVELED CHERRY-MAHOGANY TOP RAILS (clean box-triplanar UVs, zero shadow-edge acne!)
    // -------------------------------------------------------------------------
    const applyRailWoodUVs = (geo, swapAxes = false) => {
      const pos = geo.attributes.position;
      const nrm = geo.attributes.normal;
      const uvs = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const ny = Math.abs(nrm.getY(i));
        if (ny > 0.5) {
          uvs[i * 2] = swapAxes ? (z + 1.6) / 2.2 : (x + 1.6) / 2.2;
          uvs[i * 2 + 1] = swapAxes ? (x + 1.6) / 2.2 : (z + 1.6) / 2.2;
        } else {
          // Smooth side/bevel projection (eliminates smeared dark vertical stripes!)
          uvs[i * 2] = swapAxes ? (z + 1.6) / 2.2 : (x + 1.6) / 2.2;
          uvs[i * 2 + 1] = (y + 0.5) / 0.8;
        }
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    };

    const addWoodRailX = (x1, x2, signZ) => {
      const s = new THREE.Shape();
      const zIn = signZ * railInnerBackZ;
      const zOut = signZ * Z_OUT;
      s.moveTo(x1, Math.min(zIn, zOut));
      s.lineTo(x2, Math.min(zIn, zOut));
      s.lineTo(x2, Math.max(zIn, zOut));
      s.lineTo(x1, Math.max(zIn, zOut));
      s.closePath();

      const geo = extrudeXZ(s, 0.0, RAIL_HEIGHT - 0.002, {
        thickness: 0.002,
        size: 0.002,
        segments: 3,
      });
      geo.computeVertexNormals();
      applyRailWoodUVs(geo, false);
      const rail = new THREE.Mesh(geo, woodMat);
      rail.castShadow = true;
      rail.receiveShadow = false;
      table.add(rail);
    };

    const addWoodRailZ = (z1, z2, signX) => {
      const s = new THREE.Shape();
      const xIn = signX * railInnerBackX;
      const xOut = signX * X_OUT;
      s.moveTo(Math.min(xIn, xOut), z1);
      s.lineTo(Math.max(xIn, xOut), z1);
      s.lineTo(Math.max(xIn, xOut), z2);
      s.lineTo(Math.min(xIn, xOut), z2);
      s.closePath();

      const geo = extrudeXZ(s, 0.0, RAIL_HEIGHT - 0.002, {
        thickness: 0.002,
        size: 0.002,
        segments: 3,
      });
      geo.computeVertexNormals();
      applyRailWoodUVs(geo, true);
      const rail = new THREE.Mesh(geo, woodMat);
      rail.castShadow = true;
      rail.receiveShadow = false;
      table.add(rail);
    };

    const cornerRailEndX = cornerHitBackX - 0.002; // tucked cleanly under corner casting!
    const sideRailEndX = sideHitBackX; // EXACT match with side cushion jaw & casting inner curve!
    const sideWoodStart = sideHitBackX + 0.016; // wood butts cleanly under side casting lip (ZERO z-fighting!)
    const cornerRailEndZ = HALF_H - CORNER_GAP + CORNER_FLARE - 0.002;

    addWoodRailX(-cornerRailEndX, -sideWoodStart, -1);
    addWoodRailX(sideWoodStart, cornerRailEndX, -1);
    addWoodRailX(-cornerRailEndX, -sideWoodStart, 1);
    addWoodRailX(sideWoodStart, cornerRailEndX, 1);
    addWoodRailZ(-cornerRailEndZ, cornerRailEndZ, -1);
    addWoodRailZ(-cornerRailEndZ, cornerRailEndZ, 1);

    // -------------------------------------------------------------------------
    // 5. FLUSH MOTHER-OF-PEARL DIAMOND SIGHTS WITH DARK ROUTED INLAY BEZEL
    // -------------------------------------------------------------------------
    const dShape = new THREE.Shape();
    dShape.moveTo(0, 0.0108);
    dShape.lineTo(0.0058, 0);
    dShape.lineTo(0, -0.0108);
    dShape.lineTo(-0.0058, 0);
    dShape.closePath();
    const dGeo = extrudeXZ(dShape, RAIL_HEIGHT - 0.001, RAIL_HEIGHT + 0.00055);

    const bShape = new THREE.Shape();
    bShape.moveTo(0, 0.0128);
    bShape.lineTo(0.0074, 0);
    bShape.lineTo(0, -0.0128);
    bShape.lineTo(-0.0074, 0);
    bShape.closePath();
    const bGeo = extrudeXZ(bShape, RAIL_HEIGHT - 0.001, RAIL_HEIGHT + 0.0002);

    const addDiamond = (x, z, rotY = 0) => {
      const bz = new THREE.Mesh(bGeo, bezelMat);
      bz.position.set(x, 0, z);
      bz.rotation.y = rotY;
      table.add(bz);

      const d = new THREE.Mesh(dGeo, pearlMat);
      d.position.set(x, 0, z);
      d.rotation.y = rotY;
      table.add(d);
    };
    const longZ = (railInnerBackZ + Z_OUT) / 2;
    for (let i = 1; i <= 3; i++) {
      const fx = -HALF_W + (PLAY_W / 8) * i;
      addDiamond(fx, -longZ, 0);
      addDiamond(fx, longZ, 0);
      addDiamond(-fx, -longZ, 0);
      addDiamond(-fx, longZ, 0);
    }
    const shortX = (railInnerBackX + X_OUT) / 2;
    for (let i = 1; i <= 3; i++) {
      const fz = -HALF_H + (PLAY_H / 4) * i;
      addDiamond(-shortX, fz, Math.PI / 2);
      addDiamond(shortX, fz, Math.PI / 2);
    }

    // -------------------------------------------------------------------------
    // 6. MAX-DETAIL POCKET HOLES: curved rolled felt lip, gradient drop-well,
    //    pebbled leather throat liner, brushed-chrome castings & Phillips fasteners
    // -------------------------------------------------------------------------
    const screwGeo = new THREE.CylinderGeometry(0.0046, 0.0046, 0.0022, 16);
    const screwMat = new THREE.MeshStandardMaterial({
      map: createScrewHeadTexture(),
      roughness: 0.34,
      metalness: 0.85,
    });
    const chamferRingMat = new THREE.MeshStandardMaterial({
      color: '#6e767f',
      roughness: 0.38,
      metalness: 0.88,
    });

    for (const pk of POCKETS) {
      // Soft rolled slate-felt drop bevel wrapping gracefully into every pocket hole!
      const lipPts = [
        new THREE.Vector2(pk.rimR + 0.0025, 0.0003),
        new THREE.Vector2(pk.rimR + 0.0005, -0.0006),
        new THREE.Vector2(pk.rimR - 0.0012, -0.0032),
        new THREE.Vector2(pk.rimR - 0.0016, -0.009),
      ];
      const lipGeo = new THREE.LatheGeometry(lipPts, 36);
      const feltLip = new THREE.Mesh(lipGeo, leatherMat);
      feltLip.position.set(pk.x, 0, pk.z);
      table.add(feltLip);

      // Deep solid enclosed shadow-gradient drop-well cylinder (zero flat sticker look!)
      const wellWall = new THREE.Mesh(
        new THREE.CylinderGeometry(pk.rimR - 0.0008, pk.rimR * 0.86, 0.068, 36, 1, true),
        deepWellWallMat
      );
      wellWall.position.set(pk.x, -0.036, pk.z);
      table.add(wellWall);

      // Seated at y = -0.068 (strictly ABOVE skirtTrim at -0.091)
      const bottomWell = new THREE.Mesh(new THREE.CircleGeometry(pk.rimR * 0.90, 32), deepWellBottomMat);
      bottomWell.rotation.x = -Math.PI / 2;
      bottomWell.position.set(pk.x, -0.068, pk.z);
      table.add(bottomWell);

      // Thin dark-chrome chamfer trim wire edging the bottom edge of the pocket throat
      const rimWire = new THREE.Mesh(
        new THREE.TorusGeometry(pk.rimR - 0.0005, 0.0022, 8, 32),
        chamferRingMat
      );
      rimWire.rotation.x = Math.PI / 2;
      rimWire.position.set(pk.x, -0.0018, pk.z);
      table.add(rimWire);

      // Subtle black inner throat wall ONLY along the outer arc rising inside the chrome casting
      const arcR = pk.rimR + 0.0005;
      const throatH = RAIL_HEIGHT - 0.002;
      if (pk.isSide) {
        const sZ = Math.sign(pk.z);
        const hw = sideRailEndX + 0.018;
        const zIn = sZ * railInnerBackZ;
        const zOut = sZ * (Z_OUT + 0.006);
        const zCtrl = sZ * (Z_OUT + 0.016);
        const rCast = SIDE_RCast;
        const dz = zIn - pk.z;
        const dxHit = Math.sqrt(Math.max(0.0001, rCast * rCast - dz * dz));

        // Clean exact outer-semicircle vertical leather ribbon tucked strictly INSIDE brushed-chrome plate!
        const sideArcR = rCast - 0.0006;
        const aLeft = Math.atan2(zIn - pk.z, -dxHit);
        const aRight = Math.atan2(zIn - pk.z, dxHit);
        let span = aRight - aLeft;
        while (span < 0) span += Math.PI * 2;
        const midS = aLeft + span * 0.5;
        const sideArcSpan = (Math.sin(midS) * sZ > 0) ? span : -(Math.PI * 2 - span);
        const segs = 28;
        const tPos = [];
        for (let i = 0; i < segs; i++) {
          const t0 = aLeft + (sideArcSpan * i) / segs;
          const t1 = aLeft + (sideArcSpan * (i + 1)) / segs;
          const x0 = pk.x + Math.cos(t0) * sideArcR;
          const z0 = pk.z + Math.sin(t0) * sideArcR;
          const x1 = pk.x + Math.cos(t1) * sideArcR;
          const z1 = pk.z + Math.sin(t1) * sideArcR;
          tPos.push(x0, -0.02, z0, x1, -0.02, z1, x1, throatH - 0.002, z1);
          tPos.push(x0, -0.02, z0, x1, throatH - 0.002, z1, x0, throatH - 0.002, z0);
        }
        const tGeo = new THREE.BufferGeometry();
        tGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
        tGeo.computeVertexNormals();
        const throatMesh = new THREE.Mesh(tGeo, leatherMat);
        throatMesh.material.side = THREE.DoubleSide;
        table.add(throatMesh);

        // Clean solid brushed-chrome side bridge wrapping around the outer arc (NO holes.push!)
        const sShape = new THREE.Shape();
        if (sZ > 0) {
          sShape.moveTo(-hw, zIn);
          sShape.lineTo(-dxHit, zIn);
          // Outer pocket semicircle curving toward +Z (mid angle = +PI/2)
          const aL = Math.atan2(zIn - pk.z, -dxHit);
          const aR = Math.atan2(zIn - pk.z, dxHit);
          let ccwD = aR - aL;
          while (ccwD < 0) ccwD += Math.PI * 2;
          const cw = Math.sin(aL + ccwD * 0.5) < 0;
          sShape.absarc(pk.x, pk.z, rCast, aL, aR, cw);
          sShape.lineTo(hw, zIn);
          sShape.lineTo(hw, zOut);
          sShape.quadraticCurveTo(0, zCtrl, -hw, zOut);
          sShape.closePath();
        } else {
          sShape.moveTo(hw, zIn);
          sShape.lineTo(dxHit, zIn);
          // Outer pocket semicircle curving toward -Z (mid angle = -PI/2)
          const aR = Math.atan2(zIn - pk.z, dxHit);
          const aL = Math.atan2(zIn - pk.z, -dxHit);
          let ccwD = aL - aR;
          while (ccwD < 0) ccwD += Math.PI * 2;
          const cw = Math.sin(aR + ccwD * 0.5) > 0;
          sShape.absarc(pk.x, pk.z, rCast, aR, aL, cw);
          sShape.lineTo(-hw, zIn);
          sShape.lineTo(-hw, zOut);
          sShape.quadraticCurveTo(0, zCtrl, hw, zOut);
          sShape.closePath();
        }

        const cGeo = extrudeXZ(sShape, 0.001, RAIL_HEIGHT - 0.003, {
          thickness: 0.004,
          size: 0.003,
          segments: 3,
          curveSegments: 28,
        });
        const casting = new THREE.Mesh(cGeo, bronzeCastingMat);
        casting.castShadow = true;
        casting.receiveShadow = true;
        table.add(casting);

        // Two subtle flush countersunk fasteners
        [-hw + 0.017, hw - 0.017].forEach((rx) => {
          const rivet = new THREE.Mesh(screwGeo, screwMat);
          rivet.position.set(rx, RAIL_HEIGHT + 0.0005, sZ * (Z_OUT - 0.030));
          table.add(rivet);
        });
      } else {
        // Corner pocket: clean solid rounded chrome L-casting hugging the exact outer pocket arc!
        const sX = Math.sign(pk.x);
        const sZ = Math.sign(pk.z);
        const xStart = sX * (cornerRailEndX - 0.004);
        const xEnd = sX * (X_OUT + 0.008);
        const zStart = sZ * (cornerRailEndZ - 0.004);
        const zEnd = sZ * (Z_OUT + 0.008);
        const xIn = sX * railInnerBackX;
        const zIn = sZ * railInnerBackZ;
        const rCast = CORNER_RCast;
        const cornerR = 0.092;

        // Compute exact intersections of pocket arc with rail inner planes z = zIn and x = xIn
        const dz = zIn - pk.z;
        const dx = xIn - pk.x;
        const hitLongX = pk.x - sX * Math.sqrt(Math.max(0.0001, rCast * rCast - dz * dz));
        const hitShortZ = pk.z - sZ * Math.sqrt(Math.max(0.0001, rCast * rCast - dx * dx));

        const aLong = Math.atan2(zIn - pk.z, hitLongX - pk.x);
        const aShort = Math.atan2(hitShortZ - pk.z, xIn - pk.x);

        // Pick the exact arc sweep whose midpoint faces strictly toward the outer corner (sX, sZ)
        let ccwDiff = aLong - aShort;
        while (ccwDiff < 0) ccwDiff += Math.PI * 2;
        const ccwMid = aShort + ccwDiff * 0.5;
        const ccwFacesOut = Math.cos(ccwMid) * sX + Math.sin(ccwMid) * sZ > 0;
        const arcClockwise = !ccwFacesOut;
        const arcSpan = ccwFacesOut ? ccwDiff : -(Math.PI * 2 - ccwDiff);

        // Clean vertical dark-leather inner throat ribbon tucked strictly INSIDE corner chrome casting
        const cornerArcR = rCast - 0.0006;
        const segs = 28;
        const tPos = [];
        for (let i = 0; i < segs; i++) {
          const t0 = aShort + (arcSpan * i) / segs;
          const t1 = aShort + (arcSpan * (i + 1)) / segs;
          const x0 = pk.x + Math.cos(t0) * cornerArcR;
          const z0 = pk.z + Math.sin(t0) * cornerArcR;
          const x1 = pk.x + Math.cos(t1) * cornerArcR;
          const z1 = pk.z + Math.sin(t1) * cornerArcR;
          tPos.push(x0, -0.02, z0, x1, -0.02, z1, x1, throatH - 0.002, z1);
          tPos.push(x0, -0.02, z0, x1, throatH - 0.002, z1, x0, throatH - 0.002, z0);
        }
        const tGeo = new THREE.BufferGeometry();
        tGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
        tGeo.computeVertexNormals();
        const throatMesh = new THREE.Mesh(tGeo, leatherMat);
        throatMesh.material.side = THREE.DoubleSide;
        table.add(throatMesh);

        const cShape = new THREE.Shape();
        cShape.moveTo(xStart, zIn);
        cShape.lineTo(xStart, zEnd);
        cShape.lineTo(xEnd - sX * cornerR, zEnd);
        cShape.quadraticCurveTo(xEnd, zEnd, xEnd, zEnd - sZ * cornerR);
        cShape.lineTo(xEnd, zStart);
        cShape.lineTo(xIn, zStart);
        cShape.lineTo(xIn, hitShortZ);
        cShape.absarc(pk.x, pk.z, rCast, aShort, aLong, arcClockwise);
        cShape.closePath();

        const cGeo = extrudeXZ(cShape, 0.001, RAIL_HEIGHT - 0.0014, {
          thickness: 0.0022,
          size: 0.0018,
          segments: 3,
          curveSegments: 32,
        });
        const casting = new THREE.Mesh(cGeo, bronzeCastingMat);
        casting.castShadow = true;
        casting.receiveShadow = false;
        table.add(casting);

        // Two subtle flush countersunk fasteners
        const r1 = new THREE.Mesh(screwGeo, screwMat);
        r1.position.set(xStart + sX * 0.024, RAIL_HEIGHT + 0.0005, zEnd - sZ * 0.036);
        table.add(r1);
        const r2 = new THREE.Mesh(screwGeo, screwMat);
        r2.position.set(xEnd - sX * 0.036, RAIL_HEIGHT + 0.0005, zStart + sZ * 0.024);
        table.add(r2);
      }

      // Hanging molded pocket boot underneath apron
      const boot = new THREE.Mesh(
        new THREE.CylinderGeometry(pk.rimR * 0.85, pk.rimR * 0.58, 0.18, 20),
        leatherMat
      );
      boot.position.set(pk.x, -SLATE_THICKNESS - APRON_HEIGHT * 0.68, pk.z);
      table.add(boot);
    }

    // -------------------------------------------------------------------------
    // 7. ARCHITECTURAL TOURNAMENT LEGS & STRETCHER BEAMS
    // -------------------------------------------------------------------------
    const legX = HALF_W * 0.72;
    const legZ = HALF_H * 0.68;
    const legTopGeo = new THREE.BoxGeometry(0.18, 0.14, 0.18);
    const legShaftGeo = new THREE.CylinderGeometry(0.088, 0.068, LEG_HEIGHT - 0.18, 8);
    const footDiscGeo = new THREE.CylinderGeometry(0.086, 0.094, 0.042, 20);

    [
      [-legX, -legZ],
      [legX, -legZ],
      [-legX, legZ],
      [legX, legZ],
    ].forEach(([lx, lz]) => {
      const lg = new THREE.Group();
      const topBlock = new THREE.Mesh(legTopGeo, woodMat);
      topBlock.position.y = -SLATE_THICKNESS - APRON_HEIGHT - 0.07;
      topBlock.castShadow = true;
      lg.add(topBlock);

      const shaft = new THREE.Mesh(legShaftGeo, woodMat);
      shaft.position.y = -SLATE_THICKNESS - APRON_HEIGHT - 0.07 - (LEG_HEIGHT - 0.18) / 2;
      shaft.rotation.y = Math.PI / 8;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      lg.add(shaft);

      const foot = new THREE.Mesh(footDiscGeo, bronzeCastingMat);
      foot.position.y = FLOOR_Y + 0.021;
      lg.add(foot);

      // Machined chrome collar ring uniting tapered leg shaft & adjustable foot disc
      const collarRing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.072, 0.075, 0.026, 20),
        bronzeCastingMat
      );
      collarRing.position.y = FLOOR_Y + 0.052;
      lg.add(collarRing);

      lg.position.set(lx, 0, lz);
      table.add(lg);
    });

    const beamY = FLOOR_Y + 0.28;
    const crossLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, legZ * 2), woodMat);
    crossLeft.position.set(-legX, beamY, 0);
    table.add(crossLeft);
    const crossRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, legZ * 2), woodMat);
    crossRight.position.set(legX, beamY, 0);
    table.add(crossRight);
    const spine = new THREE.Mesh(new THREE.BoxGeometry(legX * 2, 0.065, 0.085), woodMat);
    spine.position.set(0, beamY, 0);
    table.add(spine);

    // Subtle green ball-in-hand headstring zone highlight
    this.headstringOverlay = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF_W + HEADSTRING_X, PLAY_H),
      new THREE.MeshBasicMaterial({
        color: '#4de89c',
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
      })
    );
    this.headstringOverlay.rotation.x = -Math.PI / 2;
    this.headstringOverlay.position.set((-HALF_W + HEADSTRING_X) / 2, 0.0016, 0);
    this.headstringOverlay.visible = false;
    table.add(this.headstringOverlay);

    this.scene.add(table);
  }

  _buildProps() {
    const props = new THREE.Group();

    const wrapperTex = createChalkWrapperTexture();
    const chalkPaperMat = new THREE.MeshStandardMaterial({ map: wrapperTex, roughness: 0.72 });
    const chalkBlueMat = new THREE.MeshStandardMaterial({ map: createChalkTopTexture(), roughness: 0.96 });
    const chalkGeo = new THREE.BoxGeometry(0.025, 0.023, 0.025);
    const chalkMats = [
      chalkPaperMat,
      chalkPaperMat,
      chalkBlueMat,
      chalkPaperMat,
      chalkPaperMat,
      chalkPaperMat,
    ];
    [
      { x: HALF_W - 0.34, z: HALF_H + RAIL_WIDTH * 0.78, ry: 0.42 },
      { x: -HALF_W + 0.42, z: -HALF_H - RAIL_WIDTH * 0.78, ry: -0.28 },
    ].forEach(({ x, z, ry }) => {
      const c = new THREE.Mesh(chalkGeo, chalkMats);
      c.position.set(x, RAIL_HEIGHT + 0.0115, z);
      c.rotation.y = ry;
      c.castShadow = true;
      props.add(c);
    });

    const woodMat = new THREE.MeshStandardMaterial({
      map: this.woodTexSet.map,
      roughness: 0.46,
      metalness: 0.05,
    });
    const rackGroup = new THREE.Group();
    const sideLen = 0.34;
    const barGeo = new THREE.BoxGeometry(sideLen, 0.032, 0.014);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const bar = new THREE.Mesh(barGeo, woodMat);
      const r = sideLen / (2 * Math.sqrt(3));
      bar.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
      bar.rotation.y = a;
      bar.castShadow = true;
      rackGroup.add(bar);
    }
    rackGroup.position.set(HALF_W * 0.72 + 0.28, FLOOR_Y + 0.14, -HALF_H * 0.68 + 0.04);
    rackGroup.rotation.set(0.28, 0.35, -1.25);
    props.add(rackGroup);

    const cueRack = new THREE.Group();
    const rackWood = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 0.055), woodMat);
    rackWood.position.set(0, FLOOR_Y + 0.42, 0);
    cueRack.add(rackWood);
    const rackTop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.055), woodMat);
    rackTop.position.set(0, FLOOR_Y + 1.52, 0);
    cueRack.add(rackTop);

    const spareShaftMat = new THREE.MeshStandardMaterial({ color: '#dec090', roughness: 0.38 });
    const spareButtMat = new THREE.MeshStandardMaterial({ color: '#241712', roughness: 0.55 });
    [-0.32, -0.11, 0.11, 0.32].forEach((cx) => {
      const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.015, 0.72, 10), spareButtMat);
      butt.position.set(cx, FLOOR_Y + 0.78, 0.032);
      cueRack.add(butt);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.011, 0.74, 10), spareShaftMat);
      shaft.position.set(cx, FLOOR_Y + 1.5, 0.032);
      cueRack.add(shaft);
    });
    cueRack.position.set(0, 0, -8.4 / 2 + 0.03);
    props.add(cueRack);

    this.scene.add(props);
  }

  _buildCueStick() {
    this.cueGroup = new THREE.Group();
    const stick = new THREE.Group();

    const tipMat = new THREE.MeshStandardMaterial({ color: '#1f6fd4', roughness: 0.92 });
    const padMat = new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.7 });
    const ferruleMat = new THREE.MeshStandardMaterial({ color: '#e6dfd0', roughness: 0.34 });
    const shaftMat = new THREE.MeshPhysicalMaterial({
      map: createMapleShaftTexture(),
      roughness: 0.32,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22,
    });
    const brassRingMat = new THREE.MeshStandardMaterial({
      color: '#cfa860',
      roughness: 0.24,
      metalness: 0.9,
    });
    const linenTex = createLinenWrapTexture();
    const wrapMat = new THREE.MeshStandardMaterial({
      map: linenTex.map,
      bumpMap: linenTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.88,
      metalness: 0.0,
    });
    const ebonyMat = new THREE.MeshPhysicalMaterial({
      color: '#171110',
      roughness: 0.26,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });
    const rubberMat = new THREE.MeshStandardMaterial({ color: '#121212', roughness: 0.95 });

    const tipDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.0059, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      tipMat
    );
    tipDome.rotation.z = -Math.PI / 2;
    tipDome.position.x = -0.004;
    stick.add(tipDome);

    const tipBody = new THREE.Mesh(new THREE.CylinderGeometry(0.0059, 0.006, 0.009, 12), tipMat);
    tipBody.rotation.z = Math.PI / 2;
    tipBody.position.x = -0.0085;
    stick.add(tipBody);

    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.0061, 0.003, 12), padMat);
    pad.rotation.z = Math.PI / 2;
    pad.position.x = -0.014;
    stick.add(pad);

    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0061, 0.0065, 0.025, 14), ferruleMat);
    ferrule.rotation.z = Math.PI / 2;
    ferrule.position.x = -0.028;
    stick.add(ferrule);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0108, 0.69, 16), shaftMat);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.x = -0.386;
    shaft.castShadow = true;
    stick.add(shaft);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.0114, 0.026, 16), ebonyMat);
    collar.rotation.z = Math.PI / 2;
    collar.position.x = -0.744;
    stick.add(collar);
    [-0.733, -0.755].forEach((rx) => {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.005, 16), brassRingMat);
      ring.rotation.z = Math.PI / 2;
      ring.position.x = rx;
      stick.add(ring);
    });

    // Classic 4-point spliced ebony/ivory/cherry veneer cue forearm
    const forearmMat = new THREE.MeshPhysicalMaterial({
      map: createCueForearmTexture(),
      roughness: 0.24,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1,
    });
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.0114, 0.0128, 0.22, 20), forearmMat);
    forearm.rotation.z = Math.PI / 2;
    forearm.position.x = -0.867;
    forearm.castShadow = true;
    stick.add(forearm);

    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0129, 0.0145, 0.30, 16), wrapMat);
    wrap.rotation.z = Math.PI / 2;
    wrap.position.x = -1.127;
    wrap.castShadow = true;
    stick.add(wrap);

    const buttSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.0146, 0.0158, 0.16, 16), ebonyMat);
    buttSleeve.rotation.z = Math.PI / 2;
    buttSleeve.position.x = -1.357;
    buttSleeve.castShadow = true;
    stick.add(buttSleeve);

    const inlayMat = new THREE.MeshStandardMaterial({ color: '#ece6d6', roughness: 0.2, metalness: 0.3 });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const dot = new THREE.Mesh(new THREE.OctahedronGeometry(0.0045, 0), inlayMat);
      dot.position.set(-1.357, Math.sin(a) * 0.0152, Math.cos(a) * 0.0152);
      stick.add(dot);
    }

    const buttCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0158, 0.0158, 0.022, 16), brassRingMat);
    buttCap.rotation.z = Math.PI / 2;
    buttCap.position.x = -1.448;
    stick.add(buttCap);

    const bumper = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.0125, 0.022, 14), rubberMat);
    bumper.rotation.z = Math.PI / 2;
    bumper.position.x = -1.469;
    stick.add(bumper);

    stick.rotation.z = -0.056;
    this.cueStickMesh = stick;
    this.cueGroup.add(stick);
    this.scene.add(this.cueGroup);
  }

  // Iconic 8BP crisp white aim lines with dark charcoal outline + ghost ball ring
  _buildAimGuides() {
    this.aimGroup = new THREE.Group();

    const makeOutlinedRibbon = (color, innerW, outerW, opacity) => {
      const grp = new THREE.Group();
      const outerGeo = new THREE.PlaneGeometry(1, outerW);
      outerGeo.rotateX(-Math.PI / 2);
      const outer = new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({
          color: '#0b161e',
          transparent: true,
          opacity: opacity * 0.88,
          depthWrite: false,
        })
      );
      const innerGeo = new THREE.PlaneGeometry(1, innerW);
      innerGeo.rotateX(-Math.PI / 2);
      const inner = new THREE.Mesh(
        innerGeo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity,
          depthWrite: false,
        })
      );
      inner.position.y = 0.0005;
      grp.add(outer);
      grp.add(inner);
      grp.userData.inner = inner;
      grp.userData.outer = outer;
      return grp;
    };

    this.aimRibbon = makeOutlinedRibbon('#ffffff', 0.0072, 0.0145, 0.94);
    this.aimGroup.add(this.aimRibbon);

    this.objRibbon = makeOutlinedRibbon('#ffffff', 0.0078, 0.0155, 0.96);
    this.aimGroup.add(this.objRibbon);

    this.deflectRibbon = makeOutlinedRibbon('#f4f8fb', 0.0058, 0.0125, 0.82);
    this.aimGroup.add(this.deflectRibbon);

    // Outer dark contrast ring + crisp white ghost ring (matches classic 8BP reticle!)
    this.ghostRingOuter = new THREE.Mesh(
      new THREE.RingGeometry(BALL_R * 0.72, BALL_R * 1.07, 44),
      new THREE.MeshBasicMaterial({
        color: '#0b161e',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.ghostRingOuter.rotation.x = -Math.PI / 2;
    this.aimGroup.add(this.ghostRingOuter);

    this.ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_R * 0.79, BALL_R * 0.99, 44),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.aimGroup.add(this.ghostRing);

    this.ghostSphere = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R * 0.94, 20, 16),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      })
    );
    this.aimGroup.add(this.ghostSphere);

    this.scene.add(this.aimGroup);
  }

  _setRibbon(mesh, x1, z1, x2, z2, y = 0.0032) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.004) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    mesh.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
    mesh.scale.set(len, 1, 1);
    mesh.rotation.set(0, -Math.atan2(dz, dx), 0);
  }

  _buildPlacementRing() {
    this.placeRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_R * 1.16, BALL_R * 1.5, 36),
      new THREE.MeshBasicMaterial({
        color: '#4de89c',
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.placeRing.rotation.x = -Math.PI / 2;
    this.placeRing.position.y = 0.004;
    this.placeRing.visible = false;
    this.scene.add(this.placeRing);
  }

  _buildBalls() {
    const geo = new THREE.SphereGeometry(BALL_R, 44, 30);
    const shadowGeo = new THREE.PlaneGeometry(BALL_D * 1.52, BALL_D * 1.52);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });

    for (const def of BALL_DEFS) {
      const tex = createBallTexture(def);
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.11,
        metalness: 0.02,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        reflectivity: 0.95,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.ballId = def.id;
      this.scene.add(mesh);
      this.ballMeshes.set(def.id, mesh);

      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.position.y = 0.0009;
      this.scene.add(shadow);
      this.ballShadows.set(def.id, shadow);
    }
  }

  syncBalls(balls, dt) {
    const up = new THREE.Vector3(0, 1, 0);
    const vel = new THREE.Vector3();
    const axis = new THREE.Vector3();
    const dq = new THREE.Quaternion();

    for (const b of balls) {
      const mesh = this.ballMeshes.get(b.id);
      const shadow = this.ballShadows.get(b.id);
      if (!mesh) continue;

      if (b.pocketed && b.dropProgress >= 1) {
        mesh.visible = false;
        if (shadow) shadow.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(b.x, b.y, b.z);

      if (shadow) {
        shadow.visible = !b.pocketed;
        shadow.position.set(b.x, 0.0009, b.z);
      }

      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0.002) {
        vel.set(b.vx, 0, b.vz);
        axis.crossVectors(up, vel).normalize();
        const angle = (speed * dt) / BALL_R;
        dq.setFromAxisAngle(axis, angle);
        mesh.quaternion.premultiply(dq);
      }
    }
  }

  resetBallRotations() {
    for (const mesh of this.ballMeshes.values()) {
      mesh.rotation.set(0, Math.random() * Math.PI * 0.4, 0);
      mesh.visible = true;
    }
  }

  updateCueAndAim({ visible, cueBall, angle, power, prediction, isFoulTarget }) {
    if (this.cueStrikeAnim.active) {
      this.aimGroup.visible = false;
      this.cueGroup.visible = true;
      return;
    }

    if (!visible || !cueBall || cueBall.pocketed) {
      this.cueGroup.visible = false;
      this.aimGroup.visible = false;
      return;
    }

    this.cueGroup.visible = true;
    this.cueGroup.position.set(cueBall.x, BALL_R + 0.004, cueBall.z);
    this.cueGroup.rotation.set(0, -angle, 0);

    const pullback = 0.052 + power * 0.42;
    this.cueStickMesh.position.set(-pullback, 0, 0);

    this.aimGroup.visible = true;
    if (prediction) {
      this._setRibbon(this.aimRibbon, cueBall.x, cueBall.z, prediction.ghostX, prediction.ghostZ);
      this.aimRibbon.userData.inner.material.color.set(isFoulTarget ? '#ff6464' : '#ffffff');

      this.ghostRingOuter.position.set(prediction.ghostX, 0.0034, prediction.ghostZ);
      this.ghostRing.position.set(prediction.ghostX, 0.0041, prediction.ghostZ);
      this.ghostRing.material.color.set(isFoulTarget ? '#ff5454' : '#ffffff');
      this.ghostSphere.position.set(prediction.ghostX, BALL_R, prediction.ghostZ);
      this.ghostSphere.material.color.set(isFoulTarget ? '#ff5454' : '#ffffff');

      if (prediction.hitType === 'ball' && prediction.targetBall) {
        const objLen = isFoulTarget ? 0.24 : 0.50;
        this._setRibbon(
          this.objRibbon,
          prediction.targetBall.x,
          prediction.targetBall.z,
          prediction.targetBall.x + prediction.objDirX * objLen,
          prediction.targetBall.z + prediction.objDirZ * objLen
        );
        this.objRibbon.userData.inner.material.color.set(isFoulTarget ? '#ff4a4a' : '#ffffff');

        if (prediction.deflectMag > 0.08 && !isFoulTarget) {
          this._setRibbon(
            this.deflectRibbon,
            prediction.ghostX,
            prediction.ghostZ,
            prediction.ghostX + prediction.cueDeflectX * 0.30 * prediction.deflectMag,
            prediction.ghostZ + prediction.cueDeflectZ * 0.30 * prediction.deflectMag
          );
        } else {
          this.deflectRibbon.visible = false;
        }
      } else {
        this.objRibbon.visible = false;
        this.deflectRibbon.visible = false;
      }
    }
  }

  startCueStrike(cueBall, angle, startPower, onImpact) {
    this.cueStrikeAnim = {
      active: true,
      t: 0,
      startPull: 0.052 + startPower * 0.42,
      onImpact,
      impacted: false,
      angle,
    };
    this.aimGroup.visible = false;
    this.cueGroup.visible = true;
    this.cueGroup.position.set(cueBall.x, BALL_R + 0.004, cueBall.z);
    this.cueGroup.rotation.set(0, -angle, 0);
  }

  updateCueStrikeAnim(dt) {
    const anim = this.cueStrikeAnim;
    if (!anim.active) return;

    anim.t += dt;
    const hitTime = 0.085;
    const endTime = 0.32;

    if (anim.t < hitTime) {
      const p = anim.t / hitTime;
      const eased = p * p;
      this.cueStickMesh.position.set(-anim.startPull * (1 - eased) - 0.036 * eased, 0, 0);
    } else {
      if (!anim.impacted) {
        anim.impacted = true;
        if (anim.onImpact) anim.onImpact();
      }
      const p = Math.min(1, (anim.t - hitTime) / (endTime - hitTime));
      this.cueStickMesh.position.set(-0.036 + 0.14 * Math.sin(p * Math.PI * 0.5), 0, 0);
      if (anim.t >= endTime) {
        anim.active = false;
        this.cueGroup.visible = false;
      }
    }
  }

  updatePlacementRing({ visible, x, z, valid, showHeadstring }) {
    this.headstringOverlay.visible = Boolean(showHeadstring);
    this.placeRing.visible = Boolean(visible);
    if (visible) {
      this.placeRing.position.set(x, 0.004, z);
      this.placeRing.material.color.set(valid ? '#4de89c' : '#ff5252');
    }
  }

  spawnImpactBurst(x, z, intensity = 0.6, color = '#fff7df') {
    const count = Math.min(12, Math.max(4, Math.floor(intensity * 10)));
    const geo = new THREE.SphereGeometry(0.007, 6, 6);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, BALL_R, z);
      const a = Math.random() * Math.PI * 2;
      const spd = 0.22 + Math.random() * 0.8 * intensity;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 0.35 + Math.random() * 0.75 * intensity,
        vz: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.20 + Math.random() * 0.18,
      });
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 4.2 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const f = 1 - p.life / p.maxLife;
      p.mesh.material.opacity = f * 0.65;
      p.mesh.scale.setScalar(0.5 + f * 0.6);
    }
  }

  screenToTable(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.feltPlane, out) ? out : null;
  }

  setCameraPreset(preset, cueBall = null, aimAngle = 0, immediate = false) {
    this.camPreset = preset;

    const aspect = this.camera.aspect || 1.6;
    const zoomScale = Math.max(1.0, 1.56 / Math.max(0.75, aspect));

    if (preset === 'overhead') {
      this.camDesiredPos.set(0.14, 4.28 * zoomScale, 0.01);
      this.camDesiredTarget.set(0.14, 0, -0.04);
      this.camLerp = 1.0;
    } else if (preset === 'broadcast') {
      this.camDesiredPos.set(-2.55 * zoomScale * 0.92, 1.88 * zoomScale * 0.92, 2.38 * zoomScale * 0.92);
      this.camDesiredTarget.set(0.02, -0.04, 0.04);
      this.camLerp = 1.0;
    } else if (preset === 'cue' && cueBall && !cueBall.pocketed) {
      const dist = 1.08;
      this.camDesiredPos.set(
        cueBall.x - Math.cos(aimAngle) * dist,
        0.50,
        cueBall.z - Math.sin(aimAngle) * dist
      );
      this.camDesiredTarget.set(
        cueBall.x + Math.cos(aimAngle) * 0.85,
        0.04,
        cueBall.z + Math.sin(aimAngle) * 0.85
      );
      this.camLerp = 1.0;
    }

    if (immediate) {
      this.camera.position.copy(this.camDesiredPos);
      this.controls.target.copy(this.camDesiredTarget);
      this.controls.update();
      this.camLerp = 0;
    }
  }

  updateCamera(dt, cueBall, aimAngle) {
    if (this.camPreset === 'cue' && cueBall && !cueBall.pocketed && !this.cueStrikeAnim.active) {
      const dist = 1.12;
      this.camDesiredPos.set(
        cueBall.x - Math.cos(aimAngle) * dist,
        0.48,
        cueBall.z - Math.sin(aimAngle) * dist
      );
      this.camDesiredTarget.set(
        cueBall.x + Math.cos(aimAngle) * 0.85,
        0.04,
        cueBall.z + Math.sin(aimAngle) * 0.85
      );
      const t = Math.min(1, dt * 6.5);
      this.camera.position.lerp(this.camDesiredPos, t);
      this.controls.target.lerp(this.camDesiredTarget, t);
    } else if (this.camLerp > 0) {
      const t = Math.min(1, dt * 6.2);
      this.camera.position.lerp(this.camDesiredPos, t);
      this.controls.target.lerp(this.camDesiredTarget, t);
      if (
        this.camera.position.distanceTo(this.camDesiredPos) < 0.015 &&
        this.controls.target.distanceTo(this.camDesiredTarget) < 0.015
      ) {
        this.camLerp = 0;
      }
    }

    this.controls.update();
    this._updateParticles(dt);
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.camPreset === 'broadcast' || this.camPreset === 'overhead') {
      this.setCameraPreset(this.camPreset);
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
