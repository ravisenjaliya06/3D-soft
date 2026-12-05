import { notify } from '@/components/common/notify';
import { Dispatch } from '@reduxjs/toolkit';
import * as THREE from 'three';
import { Dimensions } from '../interface';
import { MeshObjectData, PART_TYPES, TEXTURE_GRAIN } from '../sceneCreator/interface';
import { MeshBuilder } from '../sceneCreator/meshBuilder';
import { BandingTool } from '../sceneCreator/tools/bandingTool';
import { MATERIAL_TYPES as SIDEBAR_MATERIAL_TYPES } from '../sidebar/interface';
import { store } from '../store';
import { updateObject } from '../store/dataSlice';
import { Position } from '../store/interface';
import { updateOrRefreshOutline } from '../utils/outlineHelpers';
import { UpdateDimensionsParams, UpdatePayload } from './interface';
import { generateCompartmentsFromMesh, updateMinifixesForCupboard } from './items';

export class UpdateObjectInScene {
  private readonly scene: THREE.Scene;
  private readonly dispatch: Dispatch;
  private readonly bandingTool: BandingTool;

  constructor(scene: THREE.Scene, dispatch: Dispatch) {
    this.scene = scene;
    this.dispatch = dispatch;
    this.bandingTool = new BandingTool(scene);
  }

  /** Updates a 3D object in both the Three.js scene and the Redux store. */
  public update(
    objectId: string,
    updates: UpdatePayload,
    currentObject?: MeshObjectData,
    meshObject?: THREE.Mesh
  ): void {
    let mesh: THREE.Mesh | null = null;
    if (meshObject) {
      mesh = meshObject;
    } else {
      mesh = this.findMeshById(objectId);
    }
    if (!mesh) {
      console.warn(`[ObjectUpdater] Mesh with ID "${objectId}" not found in scene.`);
      return;
    }

    this.updateMeshGeometry(mesh, updates);
    this.updateMeshPosition(mesh, updates);
    this.updateMeshRotation(mesh, updates);
    this.updateMeshMaterial(mesh, updates);
    if (updates.textureRotation !== undefined) {
      this.updateTextureRotation(mesh, updates.textureRotation);
    }
    if (updates.textureGrain !== undefined) {
      mesh.userData.textureGrain = updates.textureGrain;
      const rotationDeg = updates.textureGrain === TEXTURE_GRAIN.VERTICAL ? 90 : 0;
      this.updateTextureRotation(mesh, rotationDeg);
    }
    if (updates.openDirection) {
      mesh.userData.openDirection = updates.openDirection;
      if (currentObject) {
        // We need to re-initialize MeshBuilder to update hinges
        // Create a temporary MeshObjectData with updated direction
        const updatedData = {
          ...currentObject,
          openDirection: updates.openDirection as any,
          material: Array.isArray(updates.material)
            ? updates.material
            : updates.material
              ? [updates.material as any]
              : currentObject.material,
        } as any;
        const builder = new MeshBuilder(updatedData, this.scene);
        builder.updateHinges(mesh);
        builder.updateHandle(mesh);
      }
    }

    if (currentObject) {
      this.updateRedux(objectId, updates, currentObject);
    }
  }

  /** Finds a mesh in the scene by its userData.objectId */
  private findMeshById(objectId: string): THREE.Mesh | null {
    let foundMesh: THREE.Mesh | null = null;

    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh && object.userData.objectId === objectId) {
        foundMesh = object;
      }
    });

    return foundMesh;
  }

  private updateTextureRotation(mesh: THREE.Mesh, rotationDeg: number): void {
    const applyRotation = (material: THREE.Material) => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return material;
      if (!material.map) return material;

      material.map.center.set(0.5, 0.5);
      material.map.rotation = THREE.MathUtils.degToRad(rotationDeg);
      material.map.needsUpdate = true;

      return material;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(applyRotation);
    } else {
      mesh.material = applyRotation(mesh.material);
    }
  }

  private updateGroovingForPlank(mesh: THREE.Mesh): void {
    // Only update grooving for BACK_PLANK
    const plankType = (mesh.userData.type || '').toUpperCase();
    if (plankType !== PART_TYPES.BACK_PLANK) {
      return;
    }

    // Recreate grooving using MeshBuilder with current mesh dimensions
    // Get mesh data from Redux store
    const state = store.getState();
    let meshData: MeshObjectData | null = null;

    if (state?.data?.objects) {
      const found = state.data.objects.find(
        (obj: MeshObjectData) => obj.id === mesh.userData.objectId
      );
      meshData = found || null;
    }

    if (meshData) {
      // Update meshData dimensions from the actual mesh geometry (most up-to-date)
      if (mesh.geometry instanceof THREE.BoxGeometry) {
        const params = mesh.geometry.parameters;
        meshData = {
          ...meshData,
          dimensions: {
            width: params.width,
            height: params.height,
            depth: params.depth,
          },
        };
      }

      // Pass scene to MeshBuilder so GroovingTool is properly initialized
      const builder = new MeshBuilder(meshData, this.scene);
      builder.updateGrooving(mesh);
    }
  }

  /** Updates geometry width, height, depth */
  private updateMeshGeometry(mesh: THREE.Mesh, updates: UpdatePayload): void {
    if (!updates.dimensions) return;
    if (!(mesh.geometry instanceof THREE.BoxGeometry)) return;

    if (mesh.userData.isMain && mesh.children.length > 8) {
      notify(
        'Cannot update dimensions of a modified cupboard. if once you add plank then it cannot be updated.'
      );
      return;
    }

    const { width, height, depth } = updates.dimensions;
    const params = mesh.geometry.parameters;
    const updateParams: UpdateDimensionsParams = {
      newWidth: width ?? params.width,
      newHeight: height ?? params.height,
      newDepth: depth ?? params.depth,
      oldWidth: params.width,
      oldHeight: params.height,
      oldDepth: params.depth,
    };

    mesh.geometry.dispose();
    mesh.geometry = new THREE.BoxGeometry(
      updateParams.newWidth,
      updateParams.newHeight,
      updateParams.newDepth
    );

    // update userData dimensions
    mesh.userData.dimensions = {
      width: updateParams.newWidth,
      height: updateParams.newHeight,
      depth: updateParams.newDepth,
    };

    if (mesh.userData.isMain === true) {
      this.updateChildrenDynamic(mesh, updateParams);
    }

    // Update banding if this is a plank
    if (this.bandingTool.isPlank(mesh)) {
      // Use async IIFE to handle async update
      (async () => {
        await this.updateBandingForPlank(mesh, updateParams);
        // Also update grooving when dimensions change
        this.updateGroovingForPlank(mesh);
      })();
    }

    if (mesh.userData.isMain) {
      this.updateChildrenDynamic(mesh, updateParams);
      updateMinifixesForCupboard(mesh);
      generateCompartmentsFromMesh(mesh);
    }

    updateOrRefreshOutline(this.scene, mesh);
  }

  /** Update banding when plank dimensions change */
  private async updateBandingForPlank(
    mesh: THREE.Mesh,
    params: UpdateDimensionsParams,
    currentObject?: MeshObjectData
  ): Promise<void> {
    // Find parent mesh for edge detection
    let parentMesh: THREE.Mesh | null = null;
    if (currentObject?.parent) {
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.userData.objectId === currentObject.parent) {
          parentMesh = obj;
        }
      });
    }

    // Use BandingTool to update banding (dimension change: only resize banding, do not reduce plank)
    await this.bandingTool.updateBanding(
      mesh,
      {
        width: params.newWidth,
        height: params.newHeight,
        depth: params.newDepth,
      },
      undefined, // Will be found from objectData
      currentObject?.edgeBanding,
      parentMesh,
      {
        material: currentObject?.material,
        id: currentObject?.id,
      },
      { isDimensionUpdate: true }
    );
  }

  //update main object with children(planks)
  private updateChildrenDynamic(mesh: THREE.Mesh, params: UpdateDimensionsParams): void {
    const { newWidth, newHeight, newDepth, oldWidth, oldHeight, oldDepth } = params;
    //Temporary fix for zero dimension
    const MIN_DIM = 0.01;
    /**
     * Calculate how much the parent mesh has scaled.
     * Example:
     *  oldWidth = 100, newWidth = 200 → scaleX = 2
     *  That means children should also double in width.
     */
    const scaleX = newWidth / (oldWidth + MIN_DIM);
    const scaleY = newHeight / (oldHeight + MIN_DIM);
    const scaleZ = newDepth / (oldDepth + MIN_DIM);

    mesh.children.forEach((child) => {
      if (!(child instanceof THREE.Mesh) || !(child.geometry instanceof THREE.BoxGeometry)) return;
      const childParams = child.geometry.parameters;
      const nextWidth = Math.max(childParams.width * scaleX, MIN_DIM);
      const nextHeight = Math.max(childParams.height * scaleY, MIN_DIM);
      const nextDepth = Math.max(childParams.depth * scaleZ, MIN_DIM);

      const nextX = child.position.x * scaleX;
      const nextY = child.position.y * scaleY;
      const nextZ = child.position.z * scaleZ;

      child.geometry.dispose();
      child.geometry = new THREE.BoxGeometry(nextWidth, nextHeight, nextDepth);

      child.position.set(nextX, nextY, nextZ);

      // update userData dimensions
      child.userData.dimensions = {
        width: nextWidth,
        height: nextHeight,
        depth: nextDepth,
      };

      if (
        child.userData.type &&
        [
          PART_TYPES.PLANK,
          PART_TYPES.VERTICAL_PLANK,
          PART_TYPES.HORIZONTAL_PLANK,
          PART_TYPES.BACK_PLANK,
        ].includes(child.userData.type)
      ) {
        this.updateGroovingForPlank(child);
      }

      updateOrRefreshOutline(this.scene, child);

      /**
       * If this child also exists in your Redux store,
       * update its dimensions + position there as well.
       */
      if (child.userData.objectId) {
        this.dispatch(
          updateObject({
            id: child.userData.objectId,
            dimensions: {
              width: nextWidth,
              height: nextHeight,
              depth: nextDepth,
            },
            position: {
              x: nextX,
              y: nextY,
              z: nextZ,
            },
          })
        );
      }
    });
  }

  /** Updates position (x, y, z) */
  private updateMeshPosition(mesh: THREE.Mesh, updates: UpdatePayload): void {
    if (!updates.position) return;

    const { x, y, z } = updates.position;
    if (x !== undefined) mesh.position.x = x;
    if (y !== undefined) mesh.position.y = y;
    if (z !== undefined) mesh.position.z = z;

    updateOrRefreshOutline(this.scene, mesh);
  }

  /** Updates rotation (in degrees → converted to radians) */
  private updateMeshRotation(mesh: THREE.Mesh, updates: UpdatePayload): void {
    if (!updates.rotation) return;

    const { x, y, z } = updates.rotation;
    if (x !== undefined) mesh.rotation.x = THREE.MathUtils.degToRad(x);
    if (y !== undefined) mesh.rotation.y = THREE.MathUtils.degToRad(y);
    if (z !== undefined) mesh.rotation.z = THREE.MathUtils.degToRad(z);

    updateOrRefreshOutline(this.scene, mesh);
  }

  /** Updates material (color or texture) */
  private updateMeshMaterial(mesh: THREE.Mesh, updates: UpdatePayload): void {
    if (!updates.material) return;

    //@ts-ignore
    const { type, value } = updates.material;

    const updateTarget = (targetMesh: THREE.Mesh) => {
      if (type === SIDEBAR_MATERIAL_TYPES.COLOR) {
        const color = new THREE.Color(value);
        this.applyColorMaterial(targetMesh, color);
      } else if (type === SIDEBAR_MATERIAL_TYPES.TEXTURE) {
        this.applyTextureMaterial(targetMesh, value);
      }
    };

    updateTarget(mesh);

    if (mesh.userData.isMain) {
      mesh.children.forEach((child) => {
        if (child instanceof THREE.Mesh) {
          updateTarget(child);
          if (child.userData.objectId && updates.material) {
            this.dispatch(
              updateObject({
                id: child.userData.objectId,
                //@ts-ignore
                material: updates.material,
              })
            );
          }
        }
      });
    }
  }

  /** Applies a solid color material */
  private applyColorMaterial(mesh: THREE.Mesh, color: THREE.Color): void {
    const applyColor = (material: THREE.Material) =>
      this.cloneStandardMaterial(material, (mat) => {
        mat.color.copy(color);
        mat.map = null;
      });

    this.updateMeshMaterialList(mesh, applyColor);
  }

  private createTextureTransformer(texture: THREE.Texture) {
    return (material: THREE.Material) =>
      this.cloneStandardMaterial(material, (mat) => {
        mat.map = texture;
        mat.color.setHex(0xffffff);
      });
  }

  private applyTextureMaterial(mesh: THREE.Mesh, textureUrl: string): void {
    const loader = new THREE.TextureLoader();
    loader.load(
      `${process.env.NEXT_PUBLIC_PUBLIC_API}${textureUrl}`,
      (texture) => {
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(2, 1);
        const applyTexture = this.createTextureTransformer(texture);
        this.updateMeshMaterialList(mesh, applyTexture);
      },
      (err) => {
        console.error(`[ObjectUpdater] Failed to load texture: ${textureUrl}`, err);
      }
    );
  }

  /** Clones a material and applies a transformation callback. */
  private cloneStandardMaterial(
    material: THREE.Material,
    transform: (mat: THREE.MeshStandardMaterial) => void
  ): THREE.MeshStandardMaterial {
    const stdMat = material.clone() as THREE.MeshStandardMaterial;
    transform(stdMat);
    stdMat.needsUpdate = true;
    return stdMat;
  }

  /** Applies a material-transforming function to a mesh's material(s) */
  private updateMeshMaterialList(
    mesh: THREE.Mesh,
    transform: (material: THREE.Material) => THREE.Material
  ): void {
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(transform);
    } else {
      mesh.material = transform(mesh.material);
    }
  }

  /** updated object data to Redux store */
  private updateRedux(objectId: string, updates: UpdatePayload, currentObject?: MeshObjectData) {
    if (!currentObject) return;

    this.dispatch(
      updateObject({
        id: objectId,
        dimensions: updates.dimensions
          ? ({ ...currentObject.dimensions, ...updates.dimensions } as Dimensions)
          : currentObject.dimensions,

        position: updates.position
          ? { ...currentObject.position, ...updates.position }
          : currentObject.position,

        rotation: updates.rotation
          ? ({ ...currentObject.rotation, ...updates.rotation } as Position)
          : currentObject.rotation,

        //@ts-ignore
        material: updates.material ?? currentObject.material,

        openDirection: updates.openDirection
          ? (updates.openDirection as any)
          : currentObject.openDirection,

        textureGrain:
          updates.textureGrain !== undefined ? updates.textureGrain : currentObject.textureGrain,
      })
    );
  }
}
