import * as THREE from 'three';
import { OBJECT_TYPES } from '../sceneCreator/interface';
import { updateEdges } from '../sceneCreator/utils';
import { store } from '../store';
import { removeObject, updateObject } from '../store/dataSlice';
import { updatePlatformHolesForSink } from '../utils/holeManager';
import { removeAllOutlines } from '../utils/outlineHelpers';
import { DistanceGuides } from './DistanceGuides';
import { MoveHandlerOptions } from './interface';

import { MoveHandler as IMoveHandler } from './moveHandlerInterface';
import { SnapManager } from './SnapManager';

export class MoveHandler implements IMoveHandler {
  private raycaster: THREE.Raycaster;
  private mouse: THREE.Vector2;
  isDragging: boolean = false;
  private draggedObject: THREE.Object3D | THREE.Mesh | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  public movableObjects: THREE.Object3D[];
  private gridBounds: MoveHandlerOptions['gridBounds'];
  private plane: THREE.Plane;
  private planeNormal: THREE.Vector3;
  private planePoint: THREE.Vector3;
  private dragOffset: THREE.Vector3;
  private initialClickPosition: THREE.Vector3;

  private snapManager: SnapManager;
  private guides = new DistanceGuides();

  constructor(options: MoveHandlerOptions) {
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    this.scene = options.scene;
    this.camera = options.camera;
    this.renderer = options.renderer;
    this.movableObjects = options.movableObjects ? options.movableObjects : [];
    this.gridBounds = options.gridBounds || {
      minX: -1000,
      maxX: 1000,
      minY: 0,
      maxY: 1000,
      minZ: -1000,
      maxZ: 1000,
    };
    this.dragOffset = new THREE.Vector3();

    this.initialClickPosition = new THREE.Vector3();
    this.snapManager = new SnapManager();

    // Create a plane for raycasting (we'll use the XZ plane at the object's Y position)
    this.planeNormal = new THREE.Vector3(0, 1, 0); // Normal for XZ plane
    this.planePoint = new THREE.Vector3(0, 0, 0); // Will be updated with object's Y position
    this.plane = new THREE.Plane(this.planeNormal, 0);
  }

  private getMousePositionOnPlane = (event: MouseEvent): THREE.Vector3 | null => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.camera);

    if (this.draggedObject) {
      this.draggedObject.getWorldPosition(this.planePoint);
      this.plane.setFromNormalAndCoplanarPoint(this.planeNormal, this.planePoint);
    }

    const intersection = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.plane, intersection)) {
      if (!this.isDragging) {
        this.initialClickPosition.copy(intersection);
        if (this.draggedObject) {
          const worldPos = new THREE.Vector3();
          this.draggedObject.getWorldPosition(worldPos);
          this.dragOffset.copy(worldPos).sub(intersection);
        }
      }
      return intersection;
    }
    return null;
  };

  private clampToGrid = (position: THREE.Vector3): THREE.Vector3 => {
    const worldPos = new THREE.Vector3();
    if (this.draggedObject) {
      this.draggedObject.getWorldPosition(worldPos);
    }
    return new THREE.Vector3(
      Math.max(this.gridBounds?.minX ?? -10, Math.min(this.gridBounds?.maxX ?? 10, position.x)),
      worldPos.y,
      Math.max(this.gridBounds?.minZ ?? -10, Math.min(this.gridBounds?.maxZ ?? 10, position.z))
    );
  };

  private onMouseMove = (event: MouseEvent) => {
    removeAllOutlines(this.scene);
    if (!this.isDragging || !this.draggedObject) return;
    let clampedPosition;
    const position = this.getMousePositionOnPlane(event);

    if (position) {
      position.add(this.dragOffset);
      clampedPosition = this.clampToGrid(position);

      const targetLocal = clampedPosition.clone();
      if (this.draggedObject.parent) {
        this.draggedObject.parent.worldToLocal(targetLocal);
      }
      this.draggedObject.position.copy(targetLocal);

      this.snapManager.snapObject(this.draggedObject, this.raycaster);
      this.guides.update(this.draggedObject, this.scene, this.camera, this.renderer.domElement);
    }
    this.mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.camera);

    this.renderer.render(this.scene, this.camera);
  };

  private onMouseDown = () => {
    if (this.draggedObject) {
      this.isDragging = true;
    }
  };

  private onMouseUp = (): THREE.Vector3 | null => {
    this.guides.clear();
    if (this.draggedObject) {
      const finalPosition = this.draggedObject.position.clone();

      if (this.draggedObject.userData.objectId) {
        const mesh = this.draggedObject as THREE.Mesh;

        if (mesh.userData.type === OBJECT_TYPES.SINK && !mesh.visible) {
          store.dispatch(removeObject(mesh.userData.objectId));
          this.scene.remove(mesh);
          this.isDragging = false;
          this.draggedObject = null;
          return null;
        }

        let width = 0;
        let height = 0;
        let depth = 0;

        if (mesh.geometry instanceof THREE.BoxGeometry) {
          width = mesh.geometry.parameters.width;
          height = mesh.geometry.parameters.height;
          depth = mesh.geometry.parameters.depth;
        }

        store.dispatch(
          updateObject({
            id: this.draggedObject.userData.objectId,
            position: { x: finalPosition.x, y: finalPosition.y, z: finalPosition.z },
            rotation: { x: mesh.rotation.x, y: mesh.rotation.y, z: mesh.rotation.z },
            dimensions: { width, height, depth },
            scale: { x: mesh.scale.x, y: mesh.scale.y, z: mesh.scale.z },
          })
        );

        if (mesh.userData.type === OBJECT_TYPES.SINK) {
          this.updatePlatformHoles(mesh);
        }
      }

      this.isDragging = false;
      this.draggedObject = null;
      window.removeEventListener('mousemove', this.onMouseMove);
      window.removeEventListener('mouseup', this.onMouseUp);
      localStorage.removeItem('clicked_point');
      return finalPosition;
    }

    return null;
  };

  private onDoubleClick = (event: MouseEvent) => {
    event.preventDefault();
    this.cleanupEventListeners();

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.camera);

    this.raycaster.params.Points.threshold = 0.1;
    this.raycaster.params.Line.threshold = 0.1;

    const intersects = this.raycaster.intersectObjects(this.movableObjects, true);

    if (intersects.length > 0) {
      let targetObject: THREE.Object3D | null = intersects[0].object;
      let depth = 0;
      const maxDepth = 10;

      while (
        targetObject &&
        !targetObject.userData.object_id &&
        !targetObject.userData.objectId &&
        depth < maxDepth
      ) {
        targetObject = targetObject.parent ?? targetObject;
        depth++;
      }

      // If we found an object and it is a MODEL, ascend further to its root wrapper
      // this matches the SelectTool logic to move the whole item at once.
      if (
        targetObject &&
        (targetObject.userData.object_id || targetObject.userData.objectId) &&
        targetObject.userData.type === 'model' // Matches OBJECT_TYPES.MODEL
      ) {
        const id = targetObject.userData.object_id || targetObject.userData.objectId;
        while (
          targetObject &&
          targetObject.parent &&
          (targetObject.parent.userData.object_id === id ||
            targetObject.parent.userData.objectId === id)
        ) {
          targetObject = targetObject.parent;
        }
      }

      if (
        targetObject &&
        (targetObject.userData.object_id || targetObject.userData.objectId) &&
        targetObject.name !== 'grid'
      ) {
        this.draggedObject = targetObject;
        const position = this.getMousePositionOnPlane(event);
        if (position) {
          this.initialClickPosition.copy(position);
          const worldPos = new THREE.Vector3();
          targetObject.getWorldPosition(worldPos);
          this.dragOffset.copy(worldPos).sub(position);
        }
        this.isDragging = true;
        window.addEventListener('mousemove', this.onMouseMove);
        window.addEventListener('mouseup', this.onMouseUp);
      }
    }
  };

  private cleanupEventListeners() {
    this.guides.clear();
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('dblclick', this.onDoubleClick);
  }

  public enableDragging(object: THREE.Object3D): Promise<THREE.Vector3 | null> {
    this.snapManager.updateSnapTargets(this.scene);
    this.cleanupEventListeners();
    this.isDragging = false;
    this.draggedObject = null;

    if (!this.movableObjects.includes(object)) {
      this.movableObjects.push(object);
    }

    this.draggedObject = object;
    this.dragOffset.set(0, 0, 0); // Reset drag offset so object snaps perfectly to mouse when started from UI
    this.isDragging = true;
    const restore = this.rememberPlacement(object);

    return new Promise((resolve) => {
      // Define event handlers
      const onMouseMoveHandler = (event: MouseEvent) => this.onMouseMove(event);
      const onMouseDownHandler = () => this.onMouseDown();
      const onDoubleClickHandler = (event: MouseEvent) => this.onDoubleClick(event);
      const onMouseUpHandler = () => {
        const finalPosition = this.onMouseUp();
        this.isDragging = false;
        this.draggedObject = null;
        cleanup();
        resolve(finalPosition);
      };

      const onKeyDownHandler = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();

          this.isDragging = false;
          this.draggedObject = null;
          cleanup();
          // Cancelled: put the item back where it was.
          restore();
          this.renderer.render(this.scene, this.camera);
          resolve(null);
        }
      };

      // Add event listeners
      window.addEventListener('mousemove', onMouseMoveHandler);
      window.addEventListener('mousedown', onMouseDownHandler);
      window.addEventListener('mouseup', onMouseUpHandler, { once: true }); // Auto-remove after firing
      window.addEventListener('dblclick', onDoubleClickHandler);
      window.addEventListener('keydown', onKeyDownHandler, { capture: true });

      // Cleanup function to remove all listeners
      const cleanup = () => {
        this.guides.clear();
        window.removeEventListener('mousemove', onMouseMoveHandler);
        window.removeEventListener('mousedown', onMouseDownHandler);
        window.removeEventListener('mouseup', onMouseUpHandler);
        window.removeEventListener('dblclick', onDoubleClickHandler);
        window.removeEventListener('keydown', onKeyDownHandler, {
          capture: true,
        });
      };
    });
  }

  /** Returns a function that undoes everything moving and snapping can change. */
  private rememberPlacement(object: THREE.Object3D) {
    const position = object.position.clone();
    const rotation = object.quaternion.clone();
    const visible = object.visible;
    const mesh = object as THREE.Mesh;
    const box =
      mesh.geometry instanceof THREE.BoxGeometry ? { ...mesh.geometry.parameters } : null;

    return () => {
      object.position.copy(position);
      object.quaternion.copy(rotation);
      object.visible = visible;
      // Snapping to a wall can stretch a platform to the wall's width.
      if (box && mesh.geometry instanceof THREE.BoxGeometry) {
        if (mesh.geometry.parameters.width !== box.width) {
          mesh.geometry.dispose();
          mesh.geometry = new THREE.BoxGeometry(box.width, box.height, box.depth);
          updateEdges(mesh, mesh.geometry);
        }
      }
      object.updateMatrixWorld(true);
    };
  }

  public disableDragging() {
    this.isDragging = false;
    this.draggedObject = null;
    this.cleanupEventListeners();
  }

  public removeMovableObject(object: THREE.Object3D) {
    const index = this.movableObjects.indexOf(object);
    if (index > -1) {
      this.movableObjects.splice(index, 1);
    }
    if (this.draggedObject === object) {
      this.disableDragging();
    }
  }

  public getDraggedObjectPosition(): THREE.Vector3 | null {
    if (this.draggedObject) {
      return this.draggedObject.position.clone();
    }
    return null;
  }

  public getObjectPosition(objectId: string): THREE.Vector3 | null {
    const targetObject = this.movableObjects.find(
      (obj) => obj.userData.object_id === objectId || obj.userData.objectId === objectId
    );
    if (targetObject) {
      return targetObject.position.clone();
    }
    return null;
  }

  public startDragging(object: THREE.Object3D): Promise<THREE.Vector3 | null> {
    return this.enableDragging(object);
  }

  private updatePlatformHoles(sink: THREE.Mesh) {
    updatePlatformHolesForSink(this.scene, sink);
  }
}
