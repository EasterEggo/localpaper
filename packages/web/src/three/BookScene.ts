import * as THREE from 'three';
import {
  LIGHT_PRESETS,
  computePageCurlVertex,
  computeTurnDurationMs,
  computeWeightProperties,
  evaluateWheelTurnIntent,
  type ReaderSettings,
} from '@localpaper/shared';

export interface PagePointerHit {
  side: 'left' | 'right';
  /** Normalized 0..1 from left edge of page */
  x: number;
  /** Normalized 0..1 from top edge of page */
  y: number;
}

export interface BookSceneCallbacks {
  canTurn: (direction: 1 | -1) => boolean;
  onTurnStart: (direction: 1 | -1) => Promise<void> | void;
  onTurnComplete: (direction: 1 | -1) => void;
  onPointerDown?: (hit: PagePointerHit) => void;
  onPointerMove?: (hit: PagePointerHit) => void;
  onPointerUp?: () => void;
  onMagnifierMove?: (
    hit: (PagePointerHit & { clientX: number; clientY: number }) | null
  ) => void;
}

const PAGE_W = 2.05;
const PAGE_H = 2.88;
const SEG_X = 28;
const SEG_Y = 18;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class BookScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private bookGroup: THREE.Group;

  private ambientLight: THREE.AmbientLight;
  private keyLight: THREE.DirectionalLight;
  private warmLight: THREE.PointLight;
  private deskMesh: THREE.Mesh;

  private leftStack: THREE.Mesh;
  private rightStack: THREE.Mesh;
  private leftCover: THREE.Mesh;
  private rightCover: THREE.Mesh;
  private spineMesh: THREE.Mesh;

  private leftPageMesh: THREE.Mesh;
  private rightPageMesh: THREE.Mesh;
  private turnFrontMesh: THREE.Mesh;
  private turnBackMesh: THREE.Mesh;

  private leftTexture: THREE.CanvasTexture;
  private rightTexture: THREE.CanvasTexture;
  private turnFrontTexture: THREE.CanvasTexture;
  private turnBackTexture: THREE.CanvasTexture;

  private dirtyLeft = false;
  private dirtyRight = false;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  private settings: ReaderSettings;
  private callbacks: BookSceneCallbacks;
  private isAnnotationMode = false;
  private isMagnifierMode = false;
  private isPointerDrawing = false;
  private pointerDownPos: { x: number; y: number } | null = null;
  private edgeClickCandidate: -1 | 1 | null = null;

  // Discrete smooth 1-scroll page-turn animation state
  private activeTurn: {
    direction: 1 | -1;
    startTime: number;
    durationMs: number;
  } | null = null;
  private isPreparingTurn = false;
  private isDestroyed = false;
  private wheelAccumulator = 0;
  private lastTurnCompletedAt = 0;

  private animFrameId = 0;
  private clock = new THREE.Clock();

  private totalPages = 20;
  private currentLeftPage = 1;
  private coverColor = '#4a2c2a';

  constructor(
    container: HTMLElement,
    initialSettings: ReaderSettings,
    canvases: {
      left: HTMLCanvasElement;
      right: HTMLCanvasElement;
      turnFront: HTMLCanvasElement;
      turnBack: HTMLCanvasElement;
    },
    callbacks: BookSceneCallbacks
  ) {
    this.container = container;
    this.settings = initialSettings;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      32,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      50
    );

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.fitCameraToBook();

    // Desk surface
    const deskGeo = new THREE.PlaneGeometry(24, 16);
    const deskMat = new THREE.MeshStandardMaterial({
      color: '#1c1510',
      roughness: 0.9,
      metalness: 0.04,
    });
    this.deskMesh = new THREE.Mesh(deskGeo, deskMat);
    this.deskMesh.position.z = -0.26;
    this.deskMesh.receiveShadow = true;
    this.scene.add(this.deskMesh);

    // Lighting rig
    this.ambientLight = new THREE.AmbientLight('#3a2d20', 0.6);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight('#ffd9a8', 1.45);
    this.keyLight.position.set(1.8, 2.6, 5.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.warmLight = new THREE.PointLight('#ffaa55', 0.6, 14);
    this.warmLight.position.set(-2.2, 1.5, 3.2);
    this.scene.add(this.warmLight);

    // Book group
    this.bookGroup = new THREE.Group();
    this.scene.add(this.bookGroup);

    const coverMat = new THREE.MeshStandardMaterial({
      color: this.coverColor,
      roughness: 0.72,
      metalness: 0.08,
    });
    const coverW = PAGE_W + 0.14;
    const coverH = PAGE_H + 0.16;
    const coverGeo = new THREE.BoxGeometry(coverW, coverH, 0.05);

    this.leftCover = new THREE.Mesh(coverGeo, coverMat);
    this.leftCover.position.set(-coverW / 2 - 0.02, 0, -0.18);
    this.leftCover.castShadow = true;
    this.leftCover.receiveShadow = true;
    this.bookGroup.add(this.leftCover);

    this.rightCover = new THREE.Mesh(coverGeo, coverMat);
    this.rightCover.position.set(coverW / 2 + 0.02, 0, -0.18);
    this.rightCover.castShadow = true;
    this.rightCover.receiveShadow = true;
    this.bookGroup.add(this.rightCover);

    const spineGeo = new THREE.CylinderGeometry(
      0.14,
      0.14,
      coverH,
      16,
      1,
      false,
      Math.PI * 0.5,
      Math.PI
    );
    this.spineMesh = new THREE.Mesh(spineGeo, coverMat);
    this.spineMesh.position.set(0, 0, -0.17);
    this.spineMesh.castShadow = true;
    this.bookGroup.add(this.spineMesh);

    const stackMat = new THREE.MeshStandardMaterial({
      color: '#e3d9c3',
      roughness: 0.92,
      metalness: 0.0,
    });
    const stackGeo = new THREE.BoxGeometry(PAGE_W - 0.01, PAGE_H - 0.02, 0.15);
    this.leftStack = new THREE.Mesh(stackGeo, stackMat);
    this.leftStack.position.set(-PAGE_W / 2, 0, -0.09);
    this.leftStack.castShadow = true;
    this.leftStack.receiveShadow = true;
    this.bookGroup.add(this.leftStack);

    this.rightStack = new THREE.Mesh(stackGeo, stackMat);
    this.rightStack.position.set(PAGE_W / 2, 0, -0.09);
    this.rightStack.castShadow = true;
    this.rightStack.receiveShadow = true;
    this.bookGroup.add(this.rightStack);

    // Canvas textures
    this.leftTexture = this.makeTexture(canvases.left);
    this.rightTexture = this.makeTexture(canvases.right);
    this.turnFrontTexture = this.makeTexture(canvases.turnFront);
    this.turnBackTexture = this.makeTexture(canvases.turnBack);

    const leftGeo = this.createStaticPageGeometry('left');
    const rightGeo = this.createStaticPageGeometry('right');

    const leftMat = new THREE.MeshStandardMaterial({
      map: this.leftTexture,
      roughness: 0.88,
      metalness: 0.01,
    });
    const rightMat = new THREE.MeshStandardMaterial({
      map: this.rightTexture,
      roughness: 0.88,
      metalness: 0.01,
    });

    this.leftPageMesh = new THREE.Mesh(leftGeo, leftMat);
    this.leftPageMesh.receiveShadow = true;
    this.bookGroup.add(this.leftPageMesh);

    this.rightPageMesh = new THREE.Mesh(rightGeo, rightMat);
    this.rightPageMesh.receiveShadow = true;
    this.bookGroup.add(this.rightPageMesh);

    // Turning page meshes (front face & back face)
    const turnGeoFront = new THREE.PlaneGeometry(PAGE_W, PAGE_H, SEG_X, SEG_Y);
    const turnGeoBack = new THREE.PlaneGeometry(PAGE_W, PAGE_H, SEG_X, SEG_Y);

    const turnFrontMat = new THREE.MeshStandardMaterial({
      map: this.turnFrontTexture,
      roughness: 0.85,
      metalness: 0.01,
      side: THREE.FrontSide,
    });
    const turnBackMat = new THREE.MeshStandardMaterial({
      map: this.turnBackTexture,
      roughness: 0.85,
      metalness: 0.01,
      side: THREE.BackSide,
    });

    const backUvs = turnGeoBack.attributes.uv;
    for (let i = 0; i < backUvs.count; i++) {
      backUvs.setX(i, 1 - backUvs.getX(i));
    }

    this.turnFrontMesh = new THREE.Mesh(turnGeoFront, turnFrontMat);
    this.turnFrontMesh.castShadow = true;
    this.turnFrontMesh.receiveShadow = true;
    this.turnFrontMesh.visible = false;
    this.bookGroup.add(this.turnFrontMesh);

    this.turnBackMesh = new THREE.Mesh(turnGeoBack, turnBackMat);
    this.turnBackMesh.castShadow = true;
    this.turnBackMesh.receiveShadow = true;
    this.turnBackMesh.visible = false;
    this.bookGroup.add(this.turnBackMesh);

    this.applySettings(initialSettings);
    this.updateStackThickness();
    this.bindEvents();
    this.animate();
  }

  /**
   * Automatically fits the camera so the 3D book fills ~92% of the viewport
   * cleanly across any screen aspect ratio.
   */
  private fitCameraToBook(): void {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    const bookW = PAGE_W * 2 + 0.42;
    const bookH = PAGE_H + 0.34;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const tanHalfV = Math.tan(vFovRad / 2);
    const tanHalfH = tanHalfV * aspect;

    // Fit both width and height tightly so the 3D book is large and comfortable to read
    const distForHeight = ((bookH / 2) / tanHalfV) * 1.03;
    const distForWidth = ((bookW / 2) / tanHalfH) * 1.06;
    const dist = Math.max(distForHeight, distForWidth);

    // Slight downward tilt for tactile 3D perspective without shrinking the book
    this.camera.position.set(0, -dist * 0.06, dist);
    this.camera.lookAt(0, 0.01, 0);
  }

  private makeTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  private createStaticPageGeometry(side: 'left' | 'right'): THREE.PlaneGeometry {
    const geo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, 20, 8);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const localX = pos.getX(i);
      const u = side === 'right' ? (localX + PAGE_W / 2) / PAGE_W : (PAGE_W / 2 - localX) / PAGE_W;
      const worldX = side === 'right' ? u * PAGE_W : -u * PAGE_W;
      const z = Math.sin(u * Math.PI) * 0.055 + u * 0.01;
      pos.setXYZ(i, worldX, pos.getY(i), z);
    }
    geo.computeVertexNormals();
    return geo;
  }

  private deformTurningPage(progress: number): void {
    const p = Math.min(1, Math.max(0, progress));
    const frontPos = this.turnFrontMesh.geometry.attributes.position;
    const backPos = this.turnBackMesh.geometry.attributes.position;

    for (let iy = 0; iy <= SEG_Y; iy++) {
      const v = 1 - iy / SEG_Y;
      for (let ix = 0; ix <= SEG_X; ix++) {
        const u = ix / SEG_X;
        const idx = iy * (SEG_X + 1) + ix;
        const pt = computePageCurlVertex(
          u,
          v,
          p,
          this.settings.paperWeight,
          PAGE_W,
          PAGE_H
        );
        // Keep the turning sheet strictly above the arched static left/right pages
        // at both the start (p~0) and end (p~1) of the flip to prevent z-fighting/flashing.
        const staticArch = Math.sin(u * Math.PI) * 0.055 + u * 0.01;
        const z = u === 0 ? 0.012 : Math.max(pt.z, staticArch) + 0.016;
        frontPos.setXYZ(idx, pt.x, pt.y, z);
        backPos.setXYZ(idx, pt.x, pt.y, z - 0.001);
      }
    }

    frontPos.needsUpdate = true;
    backPos.needsUpdate = true;
    this.turnFrontMesh.geometry.computeVertexNormals();
    this.turnBackMesh.geometry.computeVertexNormals();
  }

  public setBookMeta(coverColor: string, totalPages: number, currentLeftPage: number): void {
    this.coverColor = coverColor;
    this.totalPages = Math.max(1, totalPages);
    this.currentLeftPage = Math.max(1, currentLeftPage);
    (this.leftCover.material as THREE.MeshStandardMaterial).color.set(coverColor);
    this.updateStackThickness();
  }

  private updateStackThickness(): void {
    const props = computeWeightProperties(this.settings.paperWeight);
    const totalThickness = Math.min(
      0.34,
      Math.max(0.06, this.totalPages * props.sheetThicknessMm * 0.0035)
    );
    const ratio = Math.min(0.96, Math.max(0.04, this.currentLeftPage / Math.max(1, this.totalPages)));
    const leftH = Math.max(0.02, totalThickness * ratio);
    const rightH = Math.max(0.02, totalThickness * (1 - ratio));

    this.leftStack.scale.z = leftH / 0.15;
    this.leftStack.position.z = -leftH / 2 - 0.005;

    this.rightStack.scale.z = rightH / 0.15;
    this.rightStack.position.z = -rightH / 2 - 0.005;
  }

  public applySettings(settings: ReaderSettings): void {
    this.settings = settings;
    const preset = LIGHT_PRESETS[settings.lightPreset];

    this.scene.background = new THREE.Color(preset.bgColor);
    this.ambientLight.color.set(preset.ambientColor);
    this.ambientLight.intensity = preset.ambientIntensity * settings.lightIntensity;

    const cool = new THREE.Color('#eef4ff');
    const warm = new THREE.Color('#ff9d47');
    const keyCol = cool.clone().lerp(warm, settings.lightWarmth);
    this.keyLight.color.copy(keyCol);
    this.keyLight.intensity = preset.keyIntensity * settings.lightIntensity;

    const angleRad = settings.lightAngle * 1.1;
    this.keyLight.position.set(Math.sin(angleRad) * 4.5, 2.3, Math.cos(angleRad) * 4.8 + 1.2);

    this.warmLight.color.set(preset.keyColor);
    this.warmLight.intensity =
      preset.flicker > 0 ? 0.9 * settings.lightIntensity : 0.35 * settings.lightIntensity;

    this.updateStackThickness();
  }

  public setAnnotationMode(active: boolean): void {
    this.isAnnotationMode = active;
    this.pointerDownPos = null;
    this.edgeClickCandidate = null;
    if (!this.isMagnifierMode) {
      this.renderer.domElement.style.cursor = active ? 'crosshair' : 'default';
    }
  }

  public setMagnifierMode(active: boolean): void {
    this.isMagnifierMode = active;
    this.pointerDownPos = null;
    this.edgeClickCandidate = null;
    if (!active) {
      this.callbacks.onMagnifierMove?.(null);
      this.renderer.domElement.style.cursor = this.isAnnotationMode ? 'crosshair' : 'default';
    } else {
      this.renderer.domElement.style.cursor = 'zoom-in';
    }
  }

  public markTexturesDirty(): void {
    this.leftTexture.needsUpdate = true;
    this.rightTexture.needsUpdate = true;
    this.turnFrontTexture.needsUpdate = true;
    this.turnBackTexture.needsUpdate = true;
    this.dirtyLeft = false;
    this.dirtyRight = false;
  }

  /** Fast single-side texture update coalesced to animation frames for 120fps drawing */
  public markSideTextureDirty(side: 'left' | 'right'): void {
    if (side === 'left') this.dirtyLeft = true;
    else this.dirtyRight = true;
  }

  /** Immediate synchronous texture flush used during zero-flash turn hand-off */
  public flushSideTextureNow(side: 'left' | 'right'): void {
    if (side === 'left') {
      this.leftTexture.needsUpdate = true;
      this.dirtyLeft = false;
    } else {
      this.rightTexture.needsUpdate = true;
      this.dirtyRight = false;
    }
  }

  public triggerAnimatedTurn(direction: 1 | -1): void {
    if (this.activeTurn || this.isPreparingTurn) return;
    if (!this.callbacks.canTurn(direction)) return;

    this.isPreparingTurn = true;
    Promise.resolve(this.callbacks.onTurnStart(direction))
      .then(() => {
        this.isPreparingTurn = false;
        if (this.isDestroyed) return;
        const startCurl = direction === 1 ? 0 : 1;
        this.deformTurningPage(startCurl);
        this.turnFrontTexture.needsUpdate = true;
        this.turnBackTexture.needsUpdate = true;
        this.leftTexture.needsUpdate = true;
        this.rightTexture.needsUpdate = true;
        this.dirtyLeft = false;
        this.dirtyRight = false;
        this.turnFrontMesh.visible = true;
        this.turnBackMesh.visible = true;
        this.activeTurn = {
          direction,
          startTime: performance.now(),
          durationMs: computeTurnDurationMs(this.settings.paperWeight),
        };
      })
      .catch(() => {
        this.isPreparingTurn = false;
      });
  }

  private getPointerHit(ev: PointerEvent): PagePointerHit | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([this.leftPageMesh, this.rightPageMesh]);
    if (hits.length === 0) return null;

    const hit = hits[0];
    const uv = hit.uv;
    if (!uv) return null;
    const side: 'left' | 'right' = hit.object === this.leftPageMesh ? 'left' : 'right';
    return {
      side,
      x: Math.min(1, Math.max(0, uv.x)),
      y: Math.min(1, Math.max(0, 1 - uv.y)),
    };
  }

  private handleWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    const now = performance.now();
    // Ignore tiny momentum tail right after a turn completes
    if (this.activeTurn || this.isPreparingTurn || now - this.lastTurnCompletedAt < 110) {
      return;
    }

    const intent = evaluateWheelTurnIntent(this.wheelAccumulator, ev.deltaY, 36);
    this.wheelAccumulator = intent.remainingDelta;

    if (intent.turnDirection !== 0) {
      this.triggerAnimatedTurn(intent.turnDirection);
    }
  };

  private handlePointerDown = (ev: PointerEvent) => {
    if (!this.isAnnotationMode) {
      if (ev.button !== 0) return;
      this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
      const hit = this.getPointerHit(ev);
      if (hit && hit.side === 'left' && hit.x <= 0.22 && this.callbacks.canTurn(-1)) {
        this.edgeClickCandidate = -1;
      } else if (hit && hit.side === 'right' && hit.x >= 0.78 && this.callbacks.canTurn(1)) {
        this.edgeClickCandidate = 1;
      } else {
        this.edgeClickCandidate = null;
      }
      return;
    }
    const hit = this.getPointerHit(ev);
    if (!hit) return;
    this.isPointerDrawing = true;
    this.callbacks.onPointerDown?.(hit);
  };

  private handlePointerMove = (ev: PointerEvent) => {
    if (this.isMagnifierMode) {
      const hit = this.getPointerHit(ev);
      this.renderer.domElement.style.cursor = hit ? 'none' : 'default';
      this.callbacks.onMagnifierMove?.(
        hit ? { ...hit, clientX: ev.clientX, clientY: ev.clientY } : null
      );
      return;
    }
    if (!this.isAnnotationMode) {
      const hit = this.getPointerHit(ev);
      const canTurnEdge =
        hit !== null &&
        ((hit.side === 'left' && hit.x <= 0.22 && this.callbacks.canTurn(-1)) ||
          (hit.side === 'right' && hit.x >= 0.78 && this.callbacks.canTurn(1)));
      this.renderer.domElement.style.cursor = canTurnEdge ? 'pointer' : 'default';
      return;
    }
    if (!this.isPointerDrawing) return;
    const hit = this.getPointerHit(ev);
    if (!hit) return;
    this.callbacks.onPointerMove?.(hit);
  };

  private handlePointerLeave = () => {
    if (this.isMagnifierMode) {
      this.callbacks.onMagnifierMove?.(null);
    }
  };

  private handlePointerUp = (ev: PointerEvent) => {
    if (!this.isAnnotationMode) {
      if (this.edgeClickCandidate !== null && this.pointerDownPos) {
        const dx = ev.clientX - this.pointerDownPos.x;
        const dy = ev.clientY - this.pointerDownPos.y;
        if (Math.hypot(dx, dy) < 10) {
          this.triggerAnimatedTurn(this.edgeClickCandidate);
        }
      }
      this.edgeClickCandidate = null;
      this.pointerDownPos = null;
      return;
    }
    if (!this.isPointerDrawing) return;
    this.isPointerDrawing = false;
    this.callbacks.onPointerUp?.();
  };

  private handleResize = () => {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.fitCameraToBook();
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointerleave', this.handlePointerLeave);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('resize', this.handleResize);
  }

  private animate = () => {
    this.animFrameId = requestAnimationFrame(this.animate);
    const now = performance.now();
    const elapsed = this.clock.getElapsedTime();

    // Coalesced single-side texture uploads for smooth 60-120fps drawing
    if (this.dirtyLeft) {
      this.leftTexture.needsUpdate = true;
      this.dirtyLeft = false;
    }
    if (this.dirtyRight) {
      this.rightTexture.needsUpdate = true;
      this.dirtyRight = false;
    }

    // Candlelight / fireplace flicker
    const preset = LIGHT_PRESETS[this.settings.lightPreset];
    if (preset.flicker > 0) {
      const wave =
        Math.sin(elapsed * 7.3) * 0.5 +
        Math.sin(elapsed * 13.7) * 0.3 +
        Math.sin(elapsed * 23.1) * 0.2;
      const factor = 1 + wave * preset.flicker;
      this.keyLight.intensity = preset.keyIntensity * this.settings.lightIntensity * factor;
      this.warmLight.intensity = 0.9 * this.settings.lightIntensity * factor;
    }

    // Crisp eased page-turn animation
    if (this.activeTurn) {
      const rawT = Math.min(1, (now - this.activeTurn.startTime) / this.activeTurn.durationMs);
      const eased = easeInOutCubic(rawT);
      const curlP = this.activeTurn.direction === 1 ? eased : 1 - eased;
      this.deformTurningPage(curlP);

      if (rawT >= 1) {
        const dir = this.activeTurn.direction;
        this.activeTurn = null;
        this.lastTurnCompletedAt = now;
        this.turnFrontMesh.visible = false;
        this.turnBackMesh.visible = false;
        this.callbacks.onTurnComplete(dir);
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  public destroy(): void {
    this.isDestroyed = true;
    cancelAnimationFrame(this.animFrameId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointerleave', this.handlePointerLeave);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('resize', this.handleResize);

    this.leftTexture.dispose();
    this.rightTexture.dispose();
    this.turnFrontTexture.dispose();
    this.turnBackTexture.dispose();
    this.renderer.dispose();
    dom.remove();
  }
}
