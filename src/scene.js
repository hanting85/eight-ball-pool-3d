import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  APRON_HEIGHT,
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
  createFeltTexture,
  createFloorTexture,
  createWoodTexture,
} from './textures.js';

export class PoolScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#111317');
    this.scene.fog = new THREE.FogExp2('#111317', 0.075);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 35);
    this.camera.position.set(-2.68, 2.04, 2.38);

    // OrbitControls (used for Free Orbit and right-drag orbiting)
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0.02, 0);
    this.controls.minDistance = 1.1;
    this.controls.maxDistance = 6.2;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minPolarAngle = 0.04;
    // Right-drag orbits, middle zooms/pans disabled, left click reserved for aiming!
    this.controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };

    // Camera transition state
    this.camPreset = 'broadcast';
    this.camLerp = 0;
    this.camDesiredPos = new THREE.Vector3();
    this.camDesiredTarget = new THREE.Vector3();

    this.raycaster = new THREE.Raycaster();
    this.feltPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL_R);

    this.ballMeshes = new Map();
    this.particles = [];
    this.cueGroup = null;
    this.cueStrikeAnim = { active: false, t: 0, startPull: 0, dirX: 1, dirZ: 0 };

    this._buildLighting();
    this._buildRoom();
    this._buildTable();
    this._buildCueStick();
    this._buildAimGuides();
    this._buildPlacementRing();
    this._buildBalls();
    this.resize();
  }

  _buildLighting() {
    // Soft ambient lounge fill
    const hemi = new THREE.HemisphereLight('#d6e4ff', '#281d14', 0.55);
    this.scene.add(hemi);

    // Main overhead billiard lamp spot/directional lights
    const keyLight = new THREE.DirectionalLight('#fff2da', 1.75);
    keyLight.position.set(0.2, 3.8, 0.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1.0;
    keyLight.shadow.camera.far = 7.0;
    keyLight.shadow.camera.left = -2.2;
    keyLight.shadow.camera.right = 2.2;
    keyLight.shadow.camera.top = 1.6;
    keyLight.shadow.camera.bottom = -1.6;
    keyLight.shadow.bias = -0.0006;
    keyLight.shadow.radius = 3;
    this.scene.add(keyLight);

    // Warm dual point lights directly under the pendant fixture for lush ball speculars
    const lampLeft = new THREE.PointLight('#ffe8c4', 3.4, 7.5, 1.5);
    lampLeft.position.set(-0.68, 1.38, 0);
    this.scene.add(lampLeft);

    const lampRight = new THREE.PointLight('#ffe8c4', 3.4, 7.5, 1.5);
    lampRight.position.set(0.68, 1.38, 0);
    this.scene.add(lampRight);

    // Subtle cool back rim for dark table edge separation
    const rim = new THREE.DirectionalLight('#8bb2e8', 0.35);
    rim.position.set(-2.5, 2.0, -3.0);
    this.scene.add(rim);
  }

  _buildRoom() {
    const floorTex = createFloorTexture();
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.72,
      metalness: 0.08,
    });
    const floorY = -(SLATE_THICKNESS + APRON_HEIGHT + LEG_HEIGHT);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = floorY;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Overhead pendant lamp bar (high enough to never block overhead camera)
    const lampGroup = new THREE.Group();
    const shadeMat = new THREE.MeshStandardMaterial({
      color: '#1b3d2e',
      roughness: 0.38,
      metalness: 0.55,
      side: THREE.DoubleSide,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#c9a45c',
      roughness: 0.25,
      metalness: 0.85,
    });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: '#fff4da',
      emissive: '#ffdca2',
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });

    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.5, 12), brassMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 1.98;
    lampGroup.add(bar);

    [-0.65, 0.65].forEach((x) => {
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.24, 0.16, 28, 1, true),
        shadeMat
      );
      shade.position.set(x, 1.88, 0);
      lampGroup.add(shade);

      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.008, 8, 28), brassMat);
      trim.rotation.x = Math.PI / 2;
      trim.position.set(x, 1.80, 0);
      lampGroup.add(trim);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 16), bulbMat);
      bulb.position.set(x, 1.84, 0);
      lampGroup.add(bulb);
    });

    this.scene.add(lampGroup);
    this.lampGroup = lampGroup;
  }

  _buildTable() {
    const feltTex = createFeltTexture();
    const woodTex = createWoodTexture();

    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.88,
      metalness: 0.02,
    });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: '#0e6a43',
      roughness: 0.82,
      metalness: 0.03,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.36,
      metalness: 0.08,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#cfa960',
      roughness: 0.24,
      metalness: 0.88,
    });
    const pocketWellMat = new THREE.MeshBasicMaterial({ color: '#050505' });
    const leatherMat = new THREE.MeshStandardMaterial({
      color: '#1b1614',
      roughness: 0.72,
      metalness: 0.12,
    });

    const table = new THREE.Group();

    // Main slate bed slightly wider to extend under cushions seamlessly
    const bedW = PLAY_W + CUSHION_WIDTH * 2 + 0.04;
    const bedH = PLAY_H + CUSHION_WIDTH * 2 + 0.04;
    const feltMesh = new THREE.Mesh(new THREE.PlaneGeometry(bedW, bedH), feltMat);
    feltMesh.rotation.x = -Math.PI / 2;
    feltMesh.position.y = 0;
    feltMesh.receiveShadow = true;
    table.add(feltMesh);

    // Dark slate base slab
    const slate = new THREE.Mesh(
      new THREE.BoxGeometry(bedW + RAIL_WIDTH * 2 - 0.02, SLATE_THICKNESS, bedH + RAIL_WIDTH * 2 - 0.02),
      woodMat
    );
    slate.position.y = -SLATE_THICKNESS / 2 - 0.002;
    slate.castShadow = true;
    slate.receiveShadow = true;
    table.add(slate);

    // Apron box
    const apronW = PLAY_W + RAIL_WIDTH * 2;
    const apronH = PLAY_H + RAIL_WIDTH * 2;
    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(apronW - 0.08, APRON_HEIGHT, apronH - 0.08),
      woodMat
    );
    apron.position.y = -SLATE_THICKNESS - APRON_HEIGHT / 2;
    apron.castShadow = true;
    apron.receiveShadow = true;
    table.add(apron);

    // Gold inlay trim strip around apron
    const trimMesh = new THREE.Mesh(
      new THREE.BoxGeometry(apronW - 0.065, 0.014, apronH - 0.065),
      brassMat
    );
    trimMesh.position.y = -SLATE_THICKNESS - 0.025;
    table.add(trimMesh);

    // Helper to add a cushion + wood rail segment along X or Z
    const addLongRail = (x1, x2, zInner, signZ) => {
      const len = Math.abs(x2 - x1);
      const cx = (x1 + x2) / 2;

      // Rubber cushion lip (inner face exactly at zInner)
      const cush = new THREE.Mesh(
        new THREE.BoxGeometry(len, RAIL_HEIGHT * 0.90, CUSHION_WIDTH + 0.012),
        cushionMat
      );
      cush.position.set(cx, RAIL_HEIGHT * 0.45, zInner + signZ * ((CUSHION_WIDTH + 0.012) / 2));
      cush.castShadow = true;
      cush.receiveShadow = true;
      table.add(cush);

      // Mahogany top rail
      const railDepth = RAIL_WIDTH - CUSHION_WIDTH * 0.15 + 0.012;
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(len + 0.024, RAIL_HEIGHT, railDepth),
        woodMat
      );
      rail.position.set(
        cx,
        RAIL_HEIGHT / 2 + 0.002,
        zInner + signZ * (CUSHION_WIDTH + railDepth / 2 - 0.015)
      );
      rail.castShadow = true;
      rail.receiveShadow = true;
      table.add(rail);
    };

    const addShortRail = (z1, z2, xInner, signX) => {
      const len = Math.abs(z2 - z1);
      const cz = (z1 + z2) / 2;

      const cush = new THREE.Mesh(
        new THREE.BoxGeometry(CUSHION_WIDTH + 0.012, RAIL_HEIGHT * 0.90, len),
        cushionMat
      );
      cush.position.set(xInner + signX * ((CUSHION_WIDTH + 0.012) / 2), RAIL_HEIGHT * 0.45, cz);
      cush.castShadow = true;
      cush.receiveShadow = true;
      table.add(cush);

      const railDepth = RAIL_WIDTH - CUSHION_WIDTH * 0.15 + 0.012;
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(railDepth, RAIL_HEIGHT, len + 0.024),
        woodMat
      );
      rail.position.set(
        xInner + signX * (CUSHION_WIDTH + railDepth / 2 - 0.015),
        RAIL_HEIGHT / 2 + 0.002,
        cz
      );
      rail.castShadow = true;
      rail.receiveShadow = true;
      table.add(rail);
    };

    // Build 6 cushions & wood rail sections matching physics gaps
    addLongRail(-HALF_W + CORNER_GAP, -SIDE_GAP, -HALF_H, -1);
    addLongRail(SIDE_GAP, HALF_W - CORNER_GAP, -HALF_H, -1);
    addLongRail(-HALF_W + CORNER_GAP, -SIDE_GAP, HALF_H, 1);
    addLongRail(SIDE_GAP, HALF_W - CORNER_GAP, HALF_H, 1);
    addShortRail(-HALF_H + CORNER_GAP, HALF_H - CORNER_GAP, -HALF_W, -1);
    addShortRail(-HALF_H + CORNER_GAP, HALF_H - CORNER_GAP, HALF_W, 1);

    // Diamond sights inlaid on top of wood rails
    const diamondGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.004, 4);
    const addDiamond = (x, z) => {
      const d = new THREE.Mesh(diamondGeo, brassMat);
      d.position.set(x, RAIL_HEIGHT + 0.003, z);
      d.rotation.y = Math.PI / 4;
      table.add(d);
    };
    const longZ = HALF_H + CUSHION_WIDTH + (RAIL_WIDTH - CUSHION_WIDTH * 0.15) / 2 - 0.015;
    for (let i = 1; i <= 3; i++) {
      const fx = (-HALF_W + (PLAY_W / 8) * i);
      addDiamond(fx, -longZ);
      addDiamond(fx, longZ);
      addDiamond(-fx, -longZ);
      addDiamond(-fx, longZ);
    }
    const shortX = HALF_W + CUSHION_WIDTH + (RAIL_WIDTH - CUSHION_WIDTH * 0.15) / 2 - 0.015;
    for (let i = 1; i <= 3; i++) {
      const fz = -HALF_H + (PLAY_H / 4) * i;
      addDiamond(-shortX, fz);
      addDiamond(shortX, fz);
    }

    // Pockets (dark drop wells + leather liners + brass corner castings)
    for (const pk of POCKETS) {
      // Dark hole circle slightly above felt plane so it reads cleanly
      const well = new THREE.Mesh(new THREE.CircleGeometry(pk.rimR, 28), pocketWellMat);
      well.rotation.x = -Math.PI / 2;
      well.position.set(pk.x, 0.0018, pk.z);
      table.add(well);

      // Raised leather collar wrapping ONLY the outer half of each pocket
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(pk.rimR + 0.008, 0.017, 12, 20, Math.PI * 1.05),
        leatherMat
      );
      rim.rotation.x = Math.PI / 2;
      if (pk.isSide) {
        rim.rotation.z = pk.z < 0 ? Math.PI : 0;
      } else {
        rim.rotation.z = Math.atan2(-pk.x, pk.z);
      }
      rim.position.set(pk.x, RAIL_HEIGHT * 0.68, pk.z);
      table.add(rim);

      // Brass corner / side pocket plate wrapping outer frame
      if (pk.isSide) {
        const sidePlate = new THREE.Mesh(
          new THREE.BoxGeometry(SIDE_GAP * 2 + 0.055, RAIL_HEIGHT + 0.008, 0.095),
          brassMat
        );
        const sZ = Math.sign(pk.z);
        sidePlate.position.set(0, RAIL_HEIGHT / 2 + 0.002, sZ * (HALF_H + RAIL_WIDTH * 0.85));
        table.add(sidePlate);
      } else {
        const sX = Math.sign(pk.x);
        const sZ = Math.sign(pk.z);
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.115, 0.115, RAIL_HEIGHT + 0.01, 20),
          brassMat
        );
        cap.position.set(
          sX * (HALF_W + RAIL_WIDTH * 0.56),
          RAIL_HEIGHT / 2 + 0.002,
          sZ * (HALF_H + RAIL_WIDTH * 0.56)
        );
        cap.castShadow = true;
        table.add(cap);
      }
    }

    // Four sturdy tapered legs with brass foot ferrules
    const legGeo = new THREE.CylinderGeometry(0.088, 0.058, LEG_HEIGHT, 16);
    const footGeo = new THREE.CylinderGeometry(0.062, 0.068, 0.045, 16);
    const legX = HALF_W * 0.82;
    const legZ = HALF_H * 0.72;
    [
      [-legX, -legZ],
      [legX, -legZ],
      [-legX, legZ],
      [legX, legZ],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, -SLATE_THICKNESS - APRON_HEIGHT - LEG_HEIGHT / 2, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      table.add(leg);

      const foot = new THREE.Mesh(footGeo, brassMat);
      foot.position.set(lx, -SLATE_THICKNESS - APRON_HEIGHT - LEG_HEIGHT + 0.022, lz);
      table.add(foot);
    });

    // Subtle headstring visual bar (very faint translucent white line)
    const headLine = new THREE.Mesh(
      new THREE.PlaneGeometry(0.005, PLAY_H - 0.04),
      new THREE.MeshBasicMaterial({
        color: '#e8fff2',
        transparent: true,
        opacity: 0.16,
      })
    );
    headLine.rotation.x = -Math.PI / 2;
    headLine.position.set(HEADSTRING_X, 0.0012, 0);
    table.add(headLine);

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
    this.headstringOverlay.position.set((-HALF_W + HEADSTRING_X) / 2, 0.0015, 0);
    this.headstringOverlay.visible = false;
    table.add(this.headstringOverlay);

    this.scene.add(table);
  }

  _buildCueStick() {
    this.cueGroup = new THREE.Group();
    const stick = new THREE.Group();

    // Tip points along -X in stick local space so placing cue at cueBall facing aimDir is clean
    const tip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0055, 0.006, 0.016, 12),
      new THREE.MeshStandardMaterial({ color: '#2b7de9', roughness: 0.9 })
    );
    tip.rotation.z = Math.PI / 2;
    tip.position.x = -0.008;
    stick.add(tip);

    // Ivory ferrule
    const ferrule = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.0065, 0.028, 12),
      new THREE.MeshStandardMaterial({ color: '#f3eee0', roughness: 0.3 })
    );
    ferrule.rotation.z = Math.PI / 2;
    ferrule.position.x = -0.03;
    stick.add(ferrule);

    // Maple shaft
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0065, 0.011, 0.68, 14),
      new THREE.MeshStandardMaterial({ color: '#e3c090', roughness: 0.32, metalness: 0.05 })
    );
    shaft.rotation.z = Math.PI / 2;
    shaft.position.x = -0.384;
    shaft.castShadow = true;
    stick.add(shaft);

    // Brass joint collar
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0114, 0.0118, 0.03, 14),
      new THREE.MeshStandardMaterial({ color: '#cfa960', roughness: 0.25, metalness: 0.85 })
    );
    collar.rotation.z = Math.PI / 2;
    collar.position.x = -0.739;
    stick.add(collar);

    // Wrapped dark butt
    const butt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0118, 0.0165, 0.66, 14),
      new THREE.MeshStandardMaterial({ color: '#221512', roughness: 0.55, metalness: 0.1 })
    );
    butt.rotation.z = Math.PI / 2;
    butt.position.x = -1.084;
    butt.castShadow = true;
    stick.add(butt);

    // Brass butt cap
    const endCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0165, 0.0155, 0.035, 14),
      new THREE.MeshStandardMaterial({ color: '#cfa960', roughness: 0.25, metalness: 0.85 })
    );
    endCap.rotation.z = Math.PI / 2;
    endCap.position.x = -1.43;
    stick.add(endCap);

    // Slight natural downward tilt so cue clears the wood rails
    stick.rotation.z = -0.075;
    this.cueStickMesh = stick;
    this.cueGroup.add(stick);
    this.scene.add(this.cueGroup);
  }

  _buildAimGuides() {
    this.aimGroup = new THREE.Group();

    const makeLine = (color, opacity = 0.85) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      return new THREE.Line(geo, mat);
    };

    // Main cue-to-ghost line
    this.aimLine = makeLine('#ffffff', 0.82);
    this.aimGroup.add(this.aimLine);

    // Object ball direction preview
    this.objLine = makeLine('#ffe27a', 0.9);
    this.aimGroup.add(this.objLine);

    // Cue ball deflection tangent preview
    this.deflectLine = makeLine('#7ad8ff', 0.62);
    this.aimGroup.add(this.deflectLine);

    // Ghost ball translucent ring
    this.ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_R * 0.72, BALL_R * 0.96, 32),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.aimGroup.add(this.ghostRing);

    this.scene.add(this.aimGroup);
  }

  _buildPlacementRing() {
    this.placeRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_R * 1.15, BALL_R * 1.48, 32),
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
    const geo = new THREE.SphereGeometry(BALL_R, 36, 24);
    for (const def of BALL_DEFS) {
      const tex = createBallTexture(def);
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.14,
        metalness: 0.03,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.ballId = def.id;
      this.scene.add(mesh);
      this.ballMeshes.set(def.id, mesh);
    }
  }

  // Sync physics ball positions + physically accurate rolling quaternions
  syncBalls(balls, dt) {
    const up = new THREE.Vector3(0, 1, 0);
    const vel = new THREE.Vector3();
    const axis = new THREE.Vector3();
    const dq = new THREE.Quaternion();

    for (const b of balls) {
      const mesh = this.ballMeshes.get(b.id);
      if (!mesh) continue;

      if (b.pocketed && b.dropProgress >= 1) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(b.x, b.y, b.z);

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

    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);

    // Position cue stick behind cue ball along aim angle, pulled back by power
    this.cueGroup.visible = true;
    this.cueGroup.position.set(cueBall.x, BALL_R + 0.004, cueBall.z);
    // Notice: stick tip points in local +X? Wait: tip is at -0.008 and shaft extends to -1.43!
    // So local +X is forward (aim direction)! Rotating Y by -angle aligns local +X to (cos(angle), sin(angle)).
    this.cueGroup.rotation.set(0, -angle, 0);

    const pullback = 0.055 + power * 0.42;
    this.cueStickMesh.position.set(-pullback, 0, 0);

    // Aim guides
    this.aimGroup.visible = true;
    const y = 0.006;

    if (prediction) {
      this._setLine(
        this.aimLine,
        cueBall.x,
        y,
        cueBall.z,
        prediction.ghostX,
        y,
        prediction.ghostZ
      );

      this.ghostRing.position.set(prediction.ghostX, y, prediction.ghostZ);
      this.ghostRing.material.color.set(isFoulTarget ? '#ff5c5c' : '#ffffff');
      this.aimLine.material.color.set(isFoulTarget ? '#ff6f6f' : '#ffffff');

      if (prediction.hitType === 'ball' && prediction.targetBall) {
        const objLen = isFoulTarget ? 0.24 : 0.48;
        this.objLine.visible = true;
        this._setLine(
          this.objLine,
          prediction.targetBall.x,
          y,
          prediction.targetBall.z,
          prediction.targetBall.x + prediction.objDirX * objLen,
          y,
          prediction.targetBall.z + prediction.objDirZ * objLen
        );
        this.objLine.material.color.set(isFoulTarget ? '#ff4a4a' : '#ffe27a');

        if (prediction.deflectMag > 0.08 && !isFoulTarget) {
          this.deflectLine.visible = true;
          this._setLine(
            this.deflectLine,
            prediction.ghostX,
            y,
            prediction.ghostZ,
            prediction.ghostX + prediction.cueDeflectX * 0.30 * prediction.deflectMag,
            y,
            prediction.ghostZ + prediction.cueDeflectZ * 0.30 * prediction.deflectMag
          );
        } else {
          this.deflectLine.visible = false;
        }
      } else {
        this.objLine.visible = false;
        this.deflectLine.visible = false;
      }
    }
  }

  startCueStrike(cueBall, angle, startPower, onImpact) {
    this.cueStrikeAnim = {
      active: true,
      t: 0,
      startPull: 0.055 + startPower * 0.42,
      onImpact,
      impacted: false,
      cueX: cueBall.x,
      cueZ: cueBall.z,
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
      const x = -anim.startPull * (1 - eased) - 0.036 * eased;
      this.cueStickMesh.position.set(x, 0, 0);
    } else {
      if (!anim.impacted) {
        anim.impacted = true;
        if (anim.onImpact) anim.onImpact();
      }
      const p = Math.min(1, (anim.t - hitTime) / (endTime - hitTime));
      const x = -0.036 + 0.14 * Math.sin(p * Math.PI * 0.5);
      this.cueStickMesh.position.set(x, 0, 0);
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
    const geo = new THREE.SphereGeometry(0.008, 6, 6);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, BALL_R, z);
      const a = Math.random() * Math.PI * 2;
      const spd = 0.25 + Math.random() * 0.9 * intensity;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 0.4 + Math.random() * 0.85 * intensity,
        vz: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.22 + Math.random() * 0.18,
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
      p.mesh.material.opacity = f * 0.7;
      p.mesh.scale.setScalar(0.5 + f * 0.6);
    }
  }

  _setLine(line, x1, y1, z1, x2, y2, z2) {
    const pos = line.geometry.attributes.position;
    pos.setXYZ(0, x1, y1, z1);
    pos.setXYZ(1, x2, y2, z2);
    pos.needsUpdate = true;
  }

  // Raycast client screen coords onto table felt plane
  screenToTable(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.feltPlane, out) ? out : null;
  }

  setCameraPreset(preset, cueBall = null, aimAngle = 0) {
    this.camPreset = preset;
    // Hide overhead pendant fixture only in Overhead top-down view so it never obstructs view
    this.lampGroup.visible = preset !== 'overhead';

    if (preset === 'overhead') {
      this.camDesiredPos.set(0, 3.65, 0.01);
      this.camDesiredTarget.set(0, 0, 0);
      this.camLerp = 1.0;
    } else if (preset === 'broadcast') {
      this.camDesiredPos.set(-2.68, 2.04, 2.38);
      this.camDesiredTarget.set(0.04, 0.0, 0);
      this.camLerp = 1.0;
    } else if (preset === 'cue' && cueBall && !cueBall.pocketed) {
      const dist = 1.15;
      this.camDesiredPos.set(
        cueBall.x - Math.cos(aimAngle) * dist,
        0.58,
        cueBall.z - Math.sin(aimAngle) * dist
      );
      this.camDesiredTarget.set(
        cueBall.x + Math.cos(aimAngle) * 0.75,
        0.04,
        cueBall.z + Math.sin(aimAngle) * 0.75
      );
      this.camLerp = 1.0;
    }
    // 'orbit' leaves camera under user's direct control
  }

  updateCamera(dt, cueBall, aimAngle) {
    if (this.camPreset === 'cue' && cueBall && !cueBall.pocketed && !this.cueStrikeAnim.active) {
      const dist = 1.18;
      this.camDesiredPos.set(
        cueBall.x - Math.cos(aimAngle) * dist,
        0.56,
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
      const t = Math.min(1, dt * 5.8);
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
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
