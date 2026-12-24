import * as THREE from 'three';
import type { BookMetadata } from '@localpaper/shared';

export interface BookshelfCallbacks {
  onSelectBook: (book: BookMetadata) => void;
  onHoverBook: (book: BookMetadata | null) => void;
  onContextMenuBook?: (book: BookMetadata | null) => void;
}

interface BookMeshEntry {
  book: BookMetadata;
  group: THREE.Group;
  baseZ: number;
  targetZ: number;
  targetRotX: number;
}

function createSpineTexture(book: BookMetadata): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  // Base cover color
  ctx.fillStyle = book.coverColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle cloth/leather vertical grain
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let x = 0; x < canvas.width; x += 4) {
    ctx.fillRect(x, 0, 1, canvas.height);
  }

  // Spine edge shading
  const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0.35)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.08)');
  grad.addColorStop(0.82, 'rgba(0,0,0,0.05)');
  grad.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Decorative gold foil bands
  ctx.fillStyle = 'rgba(229, 193, 122, 0.72)';
  ctx.fillRect(10, 44, canvas.width - 20, 4);
  ctx.fillRect(10, 54, canvas.width - 20, 2);
  ctx.fillRect(10, canvas.height - 62, canvas.width - 20, 2);
  ctx.fillRect(10, canvas.height - 52, canvas.width - 20, 4);

  // Vertical title text
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#f3e5c8';
  ctx.font = '600 26px "Crimson Pro", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const title = book.title.length > 26 ? `${book.title.slice(0, 25)}…` : book.title;
  ctx.fillText(title, 0, book.author ? -12 : 0);

  if (book.author) {
    ctx.fillStyle = 'rgba(243, 229, 200, 0.72)';
    ctx.font = 'italic 17px "Crimson Pro", Georgia, serif';
    const author = book.author.length > 24 ? `${book.author.slice(0, 23)}…` : book.author;
    ctx.fillText(author, 0, 18);
  }
  ctx.restore();

  // Format badge near bottom
  ctx.fillStyle = 'rgba(243, 229, 200, 0.65)';
  ctx.font = '600 13px "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(book.format.toUpperCase(), canvas.width / 2, canvas.height - 26);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class BookshelfScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private shelfGroup: THREE.Group;
  private entries: BookMeshEntry[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-10, -10);
  private hovered: BookMeshEntry | null = null;
  private callbacks: BookshelfCallbacks;
  private animId = 0;
  private panX = 0;
  private targetPanX = 0;
  private maxPanX = 3.5;
  private staticGeometries: THREE.BufferGeometry[] = [];
  private staticMaterials: THREE.Material[] = [];

  constructor(container: HTMLElement, callbacks: BookshelfCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#161310');

    this.camera = new THREE.PerspectiveCamera(
      36,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      50
    );
    this.camera.position.set(0, 0.35, 7.2);
    this.camera.lookAt(0, 0.1, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(this.renderer.domElement);

    // Warm gallery lighting
    const ambient = new THREE.AmbientLight('#5a4635', 0.9);
    this.scene.add(ambient);

    const key = new THREE.DirectionalLight('#ffe4be', 1.7);
    key.position.set(2.5, 4.2, 5.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    this.scene.add(key);

    const fill = new THREE.PointLight('#ffaa5a', 0.85, 16);
    fill.position.set(-4, 2, 4);
    this.scene.add(fill);

    this.shelfGroup = new THREE.Group();
    this.scene.add(this.shelfGroup);

    // Back wall panel
    const backGeo = new THREE.PlaneGeometry(24, 12);
    const backMat = new THREE.MeshStandardMaterial({
      color: '#1e1712',
      roughness: 0.95,
    });
    const backWall = new THREE.Mesh(backGeo, backMat);
    backWall.position.set(0, 0, -0.95);
    backWall.receiveShadow = true;
    this.scene.add(backWall);

    // Wooden shelf plank
    const plankGeo = new THREE.BoxGeometry(16, 0.22, 1.85);
    const plankMat = new THREE.MeshStandardMaterial({
      color: '#4a301d',
      roughness: 0.72,
      metalness: 0.05,
    });
    this.staticGeometries.push(backGeo, plankGeo);
    this.staticMaterials.push(backMat, plankMat);
    const plank = new THREE.Mesh(plankGeo, plankMat);
    plank.position.set(0, -1.25, -0.05);
    plank.receiveShadow = true;
    plank.castShadow = true;
    this.shelfGroup.add(plank);

    // Upper shelf decoration
    const topPlank = new THREE.Mesh(plankGeo, plankMat);
    topPlank.position.set(0, 1.78, -0.05);
    topPlank.receiveShadow = true;
    this.shelfGroup.add(topPlank);

    this.bindEvents();
    this.animate();
  }

  private disposeEntry(entry: BookMeshEntry): void {
    const disposedMats = new Set<THREE.Material>();
    for (const child of entry.group.children) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (disposedMats.has(mat)) continue;
          disposedMats.add(mat);
          if (mat instanceof THREE.MeshStandardMaterial && mat.map) {
            mat.map.dispose();
          }
          mat.dispose();
        }
      }
    }
  }

  public setBooks(books: BookMetadata[]): void {
    // Clear and dispose existing book meshes & textures
    for (const entry of this.entries) {
      this.disposeEntry(entry);
      this.shelfGroup.remove(entry.group);
    }
    this.entries = [];
    if (this.hovered !== null) {
      this.hovered = null;
      this.callbacks.onHoverBook(null);
    } else {
      this.callbacks.onHoverBook(null);
    }

    let cursorX = 0;
    const bookWidths: number[] = [];

    for (const book of books) {
      const thickness = Math.min(0.54, Math.max(0.24, 0.22 + Math.log10(book.pageCount + 10) * 0.12));
      bookWidths.push(thickness);
      cursorX += thickness + 0.05;
    }

    const totalWidth = Math.max(0, cursorX - 0.05);
    this.maxPanX = Math.max(3.5, totalWidth / 2 - 1.5);
    this.targetPanX = Math.max(-this.maxPanX, Math.min(this.maxPanX, this.targetPanX));
    this.panX = Math.max(-this.maxPanX, Math.min(this.maxPanX, this.panX));
    let x = -totalWidth / 2;

    books.forEach((book, idx) => {
      const thickness = bookWidths[idx];
      const height = 2.05 + ((idx * 37) % 10) * 0.032; // slight organic height variation
      const depth = 1.38;

      const group = new THREE.Group();
      const spineTex = createSpineTexture(book);

      const spineMat = new THREE.MeshStandardMaterial({
        map: spineTex,
        roughness: 0.68,
        metalness: 0.06,
      });
      const coverMat = new THREE.MeshStandardMaterial({
        color: book.coverColor,
        roughness: 0.74,
        metalness: 0.05,
      });
      const pagesMat = new THREE.MeshStandardMaterial({
        color: '#e9dfc9',
        roughness: 0.92,
      });

      // Box materials: +x, -x, +y (top pages), -y, +z (spine facing user), -z
      const geo = new THREE.BoxGeometry(thickness, height, depth);
      const mesh = new THREE.Mesh(geo, [
        coverMat,
        coverMat,
        pagesMat,
        pagesMat,
        spineMat,
        pagesMat,
      ]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.bookId = book.id;
      group.add(mesh);

      const centerX = x + thickness / 2;
      group.position.set(centerX, -1.14 + height / 2, 0);
      this.shelfGroup.add(group);

      this.entries.push({
        book,
        group,
        baseZ: 0,
        targetZ: 0,
        targetRotX: 0,
      });

      x += thickness + 0.05;
    });
  }

  private pickEntryAtClientPos(clientX: number, clientY: number): BookMeshEntry | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const meshes = this.entries.map((e) => e.group.children[0]);
    const hits = this.raycaster.intersectObjects(meshes);

    const hitId = hits.length > 0 ? (hits[0].object.userData.bookId as string) : null;
    return this.entries.find((e) => e.book.id === hitId) ?? null;
  }

  private handlePointerMove = (ev: PointerEvent) => {
    const found = this.pickEntryAtClientPos(ev.clientX, ev.clientY);

    if (found !== this.hovered) {
      this.hovered = found;
      this.renderer.domElement.style.cursor = found ? 'pointer' : 'default';
      this.callbacks.onHoverBook(found ? found.book : null);
    }

    for (const entry of this.entries) {
      const isHov = entry === found;
      entry.targetZ = isHov ? 0.42 : entry.baseZ;
      entry.targetRotX = isHov ? 0.08 : 0;
    }
  };

  private handleClick = (ev: MouseEvent) => {
    const found = this.pickEntryAtClientPos(ev.clientX, ev.clientY);
    if (found) {
      this.callbacks.onSelectBook(found.book);
    }
  };

  private handleContextMenu = (ev: MouseEvent) => {
    const found = this.pickEntryAtClientPos(ev.clientX, ev.clientY);
    if (found) {
      ev.preventDefault();
      this.callbacks.onContextMenuBook?.(found.book);
    }
  };

  public panBy(deltaX: number): void {
    this.targetPanX = Math.max(-this.maxPanX, Math.min(this.maxPanX, this.targetPanX + deltaX));
  }

  private handleWheel = (ev: WheelEvent) => {
    const delta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
    this.targetPanX = Math.max(
      -this.maxPanX,
      Math.min(this.maxPanX, this.targetPanX - delta * 0.004)
    );
  };

  private handleResize = () => {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('click', this.handleClick);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    dom.addEventListener('wheel', this.handleWheel, { passive: true });
    window.addEventListener('resize', this.handleResize);
  }

  private animate = () => {
    this.animId = requestAnimationFrame(this.animate);
    this.panX += (this.targetPanX - this.panX) * 0.1;
    this.shelfGroup.position.x = this.panX;

    for (const entry of this.entries) {
      entry.group.position.z += (entry.targetZ - entry.group.position.z) * 0.16;
      entry.group.rotation.x += (entry.targetRotX - entry.group.rotation.x) * 0.16;
    }

    this.renderer.render(this.scene, this.camera);
  };

  public destroy(): void {
    cancelAnimationFrame(this.animId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('click', this.handleClick);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('resize', this.handleResize);
    for (const entry of this.entries) {
      this.disposeEntry(entry);
      this.shelfGroup.remove(entry.group);
    }
    this.entries = [];
    for (const geo of this.staticGeometries) geo.dispose();
    for (const mat of this.staticMaterials) mat.dispose();
    this.renderer.dispose();
    dom.remove();
  }
}
