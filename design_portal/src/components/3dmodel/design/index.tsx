import { notify } from '@/components/common/notify';
import ShortcutsHelp from '@/components/common/ShortcutsHelp';
import EstimatePanel from '../estimate/EstimatePanel';
import { useRouter } from 'next/router';
import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { MoveHandler } from '../handler/moveHandler';
import { useAppDispatch, useAppSelector } from '../hooks';
import { FloorManager } from '../sceneCreator/floorManager';
import { FLOOR_PLAN_TYPES, MATERIAL_TYPES } from '../sceneCreator/interface';
import { SaveToLibraryPopup } from '../sceneCreator/popup/SaveToLibraryPopup';
import HelperTool from '../sceneCreator/tools/HelperTool';
import { ObjectsSaver } from '../sceneCreator/tools/objectSaver';
import { OutlineManager } from '../sceneCreator/tools/quickHideTool';
import { deleteObject } from '../sceneCreator/utils';
import ContextMenu from './ContextMenu';
import ItemList from './ItemList';
import MultiSelect from './MultiSelect';
import Onboarding from './Onboarding';
import { store } from '../store';
import { setHoverdMesh, updateObject } from '../store/dataSlice';
import { setScene } from '../store/sceneSlice';
import { selectIsLatestVersion } from '../store/selectors';
import { isPlankObjectFindByName } from '../utils/objectTypes';
import { hasUnsavedChanges, isTypingTarget, requestCopySelected } from '../utils/editorSession';
import { gettingDesignID, gettingVersionID } from '../utils/routeIds';
import { DistanceTool } from './distance/distance';
import { DesignProps, ThreeDView } from './interface';
import MeasurementTool from './MeasurementTool';
import { getOrCreateThreeDView } from './sceneSingleton';
export { gettingDesignID, gettingVersionID } from '../utils/routeIds';

export function removeExistingLines() {
  /** Removes all existing outline line objects from the 3D scene. */

  const design3D = store.getState().scene.scene;

  const toRemove: THREE.Object3D[] = [];

  design3D.traverse((child) => {
    if (child.name.includes('outline')) {
      toRemove.push(child);
    }
  });

  toRemove.forEach((obj) => {
    if (obj.parent) {
      obj.parent.remove(obj);
    }
  });
}

export function createOutlineForObject(mesh: THREE.Mesh): THREE.LineSegments | null {
  /** Creates a yellow outline (edge highlight) for the given 3D mesh object. */

  if (!mesh.geometry) return null;

  const edges = new THREE.EdgesGeometry(mesh.geometry);
  const outlineMaterial = new THREE.LineBasicMaterial({
    color: 0xffff00,
    linewidth: 2,
    depthTest: false,
  });
  const outlineLines = new THREE.LineSegments(edges, outlineMaterial);

  // Compute world position, rotation, scale
  mesh.updateWorldMatrix(true, false);
  const worldPosition = new THREE.Vector3();
  const worldQuaternion = new THREE.Quaternion();
  const worldScale = new THREE.Vector3();
  mesh.matrixWorld.decompose(worldPosition, worldQuaternion, worldScale);

  outlineLines.position.copy(worldPosition);
  outlineLines.quaternion.copy(worldQuaternion);
  outlineLines.scale.copy(worldScale);

  outlineLines.name = `outline-${mesh.userData.objectId}`;
  outlineLines.userData.isOutline = true;
  outlineLines.userData.outlineFor = mesh.userData.objectId;

  return outlineLines;
}

const Design: React.FC<DesignProps> = ({ setDesign3D }) => {
  const router = useRouter();
  const designId = (router.query.designid as string) ?? gettingDesignID() ?? '';
  const dispatch = useAppDispatch();
  const sceneFromState = useAppSelector((state) => state.scene.scene);
  const isQuickHideActive = useAppSelector((state) => state.data.isQuickHideActive);
  const isMeasurementActive = useAppSelector((state) => state.data.isMeasurementActive);
  const currentUnitType = useAppSelector((state) => state.data.currentUnitType);
  const objects = useAppSelector((state) => state.data.objects);
  const isLatestVersion = useAppSelector(selectIsLatestVersion);
  const mountRef = useRef<HTMLDivElement>(null);
  const [design3D, setLocalDesign3D] = useState<ThreeDView | null>(null);
  const [selectedObject, setSelectedObject] = useState<THREE.Mesh | null>(null);
  const [helperToolObject, setHelperToolObject] = useState<THREE.Mesh | null>(null);

  const [outline, setOutline] = useState<THREE.Object3D | null>(null);
  const [moveHandler, setMoveHandler] = useState<MoveHandler | null>(null);
  const hoverOutlineRef = useRef<THREE.LineSegments | null>(null);
  const lastHoveredObjectRef = useRef<THREE.Mesh | null>(null);
  const outlineRef = useRef<OutlineManager | null>(null);
  const dimToolRef = useRef<DistanceTool | null>(null);
  const prevFloorDataRef = useRef<string>('');
  const [showSavePopup, setShowSavePopup] = React.useState(false);
  const [catalogName, setCatalogName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  useEffect(() => {
    if (!mountRef.current || !designId) return;

    const versionId = (router.query.versionid as string) ?? gettingVersionID();

    // Get or create scene for this design (each design has its own scene)
    const threeDView = getOrCreateThreeDView(mountRef.current, designId, versionId, dispatch);

    setLocalDesign3D(threeDView);
    setDesign3D(threeDView);
    dispatch(setScene(threeDView.scene));

    const dimTool = new DistanceTool(threeDView.scene);
    dimTool.enableEditing(threeDView, (mesh, newPos) => {
      const objectId = mesh.userData?.objectId;
      if (!objectId) return;

      dispatch(
        updateObject({
          id: objectId,
          position: {
            x: newPos.x,
            y: newPos.y,
            z: newPos.z,
          },
        })
      );
    });

    dimToolRef.current = dimTool;

    const handler = new MoveHandler({
      scene: threeDView.scene,
      camera: threeDView.camera as THREE.PerspectiveCamera,
      renderer: threeDView.renderer,
      movableObjects: [],
    });
    setMoveHandler(handler);

    threeDView.scene.traverse((object) => {
      if (
        object.name === 'grid' ||
        object instanceof THREE.GridHelper ||
        object.name === 'floor' ||
        object.name === 'Sky'
      ) {
        object.raycast = () => [];
      }
    });

    return () => {
      if (mountRef.current && threeDView.renderer?.domElement?.parentNode === mountRef.current) {
        try {
          mountRef.current.removeChild(threeDView.renderer.domElement);
        } catch {
          // ignore
        }
      }
      setLocalDesign3D(null);
      setDesign3D(null);
      setMoveHandler(null);
      setSelectedObject(null);
      setHelperToolObject(null);
    };
  }, [designId, router.query.versionid]);

  useEffect(() => {
    if (!design3D) return;
    if (!outlineRef.current) {
      outlineRef.current = new OutlineManager();
    }
  }, [design3D]);

  useEffect(() => {
    if (design3D && sceneFromState && sceneFromState === design3D.scene) {
      sceneFromState.children.forEach((child) => {
        if (!design3D.scene.getObjectById(child.id)) {
          design3D.scene.add(child.clone());
        }
      });
      design3D.renderer.render(design3D.scene, design3D.camera);
    }
  }, [sceneFromState, design3D]);

  useEffect(() => {
    if (!design3D) return;
    outlineRef.current?.setQuickHide(isQuickHideActive);
    outlineRef.current?.toggle();
  }, [isQuickHideActive]);

  useEffect(() => {
    if (!design3D) return;

    if (outline) {
      design3D.scene.remove(outline);
      if (outline instanceof THREE.LineSegments) {
        outline.geometry?.dispose();
        if (outline.material instanceof THREE.Material) {
          outline.material.dispose();
        } else if (Array.isArray(outline.material)) {
          outline.material.forEach((material) => material.dispose());
        }
      }
      setOutline(null);
    }

    if (selectedObject instanceof THREE.Mesh) {
      // 1. Clear old dimensions globally
      dimToolRef.current?.clearAllDistances();
      // 2. If it's a plank, show dimensions
      if (isPlankObjectFindByName(selectedObject)) {
        dimToolRef.current?.showDistances(selectedObject);
      }
      // NOTE: Outline creation is now handled by the SelectTool logic that triggered this selection.
      setOutline(null); // Clear any local outline reference we might have had
    } else {
      // If nothing selected or selection cleared
      if (design3D && design3D.scene) {
        dimToolRef.current?.clearAllDistances();
      }
    }
  }, [design3D, selectedObject]);

  const SELECTABLE_KEYS = [
    'PLANK',
    'DOOR',
    'DRAWER',
    'INVISIBLEBOX',
    'WALL',
    'CABINET',
    'CUPBOARD',
    'TABLE',
    'PLATFORM',
    'FLOOR',
    'MODEL',
  ];
  const isSelectableMesh = (obj: THREE.Object3D) =>
    obj instanceof THREE.Mesh &&
    SELECTABLE_KEYS.some((key) => obj.name.toUpperCase().includes(key));

  useEffect(() => {
    if (isMeasurementActive && design3D && hoverOutlineRef.current) {
      design3D.scene.remove(hoverOutlineRef.current);
      if (hoverOutlineRef.current.geometry) {
        hoverOutlineRef.current.geometry.dispose();
      }
      if (hoverOutlineRef.current.material instanceof THREE.Material) {
        hoverOutlineRef.current.material.dispose();
      }
      hoverOutlineRef.current = null;
      lastHoveredObjectRef.current = null;
    }
  }, [isMeasurementActive, design3D, hoverOutlineRef]);

  useEffect(() => {
    if (!design3D) return;

    const selector = design3D.selector;
    if (!selector) return;

    // Use a ref to debounce the dispatch
    const hoverTimeoutRef = { current: null as NodeJS.Timeout | null };

    selector.onHover = (mesh) => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);

      hoverTimeoutRef.current = setTimeout(() => {
        dispatch(setHoverdMesh(mesh));
      }, 50); // 50ms debounce
    };

    selector.onSelect = (mesh) => {
      setSelectedObject(mesh);
    };

    selector.onShowHelperTool = (mesh) => {
      setHelperToolObject(mesh);
    };
  }, [design3D]);

  useEffect(() => {
    if (!design3D || !design3D.transformControls) return;

    const transformControls = design3D.transformControls;

    if (selectedObject && selectedObject.userData && selectedObject.userData.isGLB) {
      if (transformControls.attach) {
        transformControls.attach(selectedObject);
      }
    } else {
      if (transformControls.detach) {
        transformControls.detach();
      }
    }

    const onTransformChange = (event: any) => {
      if (event && event.value) return; // Only sync when dragging stops (mouse released)

      if (!selectedObject) return;

      const objectId = selectedObject.userData.objectId;
      if (!objectId) return;
      // Update Redux store with new position/rotation/scale
      dispatch(
        updateObject({
          id: objectId,
          position: {
            x: selectedObject.position.x,
            y: selectedObject.position.y,
            z: selectedObject.position.z,
          },
          rotation: {
            x: selectedObject.rotation.x,
            y: selectedObject.rotation.y,
            z: selectedObject.rotation.z,
          },
          scale: {
            x: selectedObject.scale.x,
            y: selectedObject.scale.y,
            z: selectedObject.scale.z,
          },
        })
      );
    };

    transformControls.addEventListener('dragging-changed', onTransformChange);

    return () => {
      transformControls.removeEventListener('dragging-changed', onTransformChange);
    };
  }, [design3D, selectedObject, dispatch]);

  const handleKeyboardEvents = (event: KeyboardEvent) => {
    // Keys typed into a text field belong to that field, not to the 3D scene.
    if (isTypingTarget(event.target)) return;
    const mod = event.ctrlKey || event.metaKey;

    if ((event.key === 'Delete' || event.key === 'Backspace') && !mod) {
      if (!isLatestVersion) return;
      event.preventDefault();
      if (store.getState().data.selectedObject) {
        deleteObject();
        notify('Item deleted. Press Ctrl+Z to undo.', 'success');
      }
      return;
    }

    // Ctrl+D: copy the selected item (Ctrl+Shift+D is the screenshot, in the header).
    if (mod && !event.shiftKey && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      if (isLatestVersion && !requestCopySelected()) {
        notify('Select a cabinet first, then press Ctrl+D to copy it.');
      }
      return;
    }

    if (design3D && design3D.transformControls && mod) {
      const key = event.key.toLowerCase();
      if (key === 'g') {
        event.preventDefault();
        design3D.transformControls.setMode('translate');
      } else if (key === 's' && event.shiftKey) {
        // Plain Ctrl+S saves the design (handled in the header).
        event.preventDefault();
        design3D.transformControls.setMode('scale');
      } else if (key === 'e') {
        event.preventDefault();
        design3D.transformControls.setMode('rotate');
      }
    }

    if (event.key === 'Escape') {
      if (design3D && design3D.selector) {
        design3D.selector.deselect();
        setSelectedObject(null);
      }
    }
  };

  useEffect(() => {
    window.addEventListener('keydown', handleKeyboardEvents);
    return () => {
      window.removeEventListener('keydown', handleKeyboardEvents);
    };
  }, [selectedObject, design3D, moveHandler, isSelectableMesh, isLatestVersion]);

  // Warn before leaving with changes that are not saved yet
  // (closing the tab, reloading, or moving to another page in the app).
  useEffect(() => {
    const UNSAVED_MESSAGE = 'You have unsaved changes. Leave without saving?';
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges()) return;
      event.preventDefault();
      event.returnValue = UNSAVED_MESSAGE;
    };
    const onRouteChangeStart = (url: string) => {
      if (!hasUnsavedChanges() || url === router.asPath) return;
      if (window.confirm(UNSAVED_MESSAGE)) return;
      router.events.emit('routeChangeError');
      throw Object.assign(new Error('Route change cancelled: unsaved changes'), {
        cancelled: true,
      });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    router.events.on('routeChangeStart', onRouteChangeStart);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      router.events.off('routeChangeStart', onRouteChangeStart);
    };
  }, [router]);

  // Sync floor from Redux data.objects to 3D scene
  // FloorManager creates the initial floor geometry
  // MeshBuilder handles texture updates for existing floor meshes
  useEffect(() => {
    if (!design3D?.scene) return;

    // Filter floor objects from data.objects array
    const floorObjects = objects.filter((obj) => obj.type === FLOOR_PLAN_TYPES.FLOOR);

    if (floorObjects.length === 0) {
      if (prevFloorDataRef.current !== '') {
        const floorManager = new FloorManager(design3D.scene, []);
        floorManager.syncData();
        prevFloorDataRef.current = '';
      }
      return;
    }

    // Convert MeshObjectData back to Floor format for FloorManager
    const floorData = floorObjects.map((obj) => {
      // Extract texture URL from floor material
      let textureUrl = '/textures/floor_white.jpg'; // Default
      if (obj.material && Array.isArray(obj.material)) {
        const floorMaterial = obj.material.find((mat) => mat.type === MATERIAL_TYPES.MISCELLANEOUS);
        if (floorMaterial?.textures && floorMaterial.textures.length > 0) {
          const textureDetail = floorMaterial.textures[0].textureDetail;
          if (textureDetail?.image) {
            // Add API base URL prefix if texture path starts with /media
            if (textureDetail.image.startsWith('/media')) {
              textureUrl = `${process.env.NEXT_PUBLIC_PUBLIC_API}${textureDetail.image}`;
            } else {
              textureUrl = textureDetail.image;
            }
          }
        }
      }

      return {
        id: obj.id,
        points: obj.floorData?.points || [],
        walls: obj.floorData?.walls || [],
        textureUrl: textureUrl,
      };
    });

    const currentFloorDataStr = JSON.stringify(floorData);
    if (prevFloorDataRef.current === currentFloorDataStr) {
      return;
    }
    prevFloorDataRef.current = currentFloorDataStr;

    const floorManager = new FloorManager(design3D.scene, floorData);
    floorManager.syncData();
  }, [design3D, objects]);

  const handleConfirmSave = () => {
    if (!catalogName.trim()) {
      setError('Library name is required');
      return;
    }

    const saver = new ObjectsSaver();
    saver.saveObject(catalogName.trim());
    setShowSavePopup(false);
  };

  return (
    <div style={{ position: 'absolute', width: '100%', height: '100%' }}>
      <div ref={mountRef} style={{ width: '100%', height: '100%' }}></div>
      {design3D && (
        <>
          <MeasurementTool
            design3D={design3D}
            isActive={isMeasurementActive}
            unitType={currentUnitType}
            onComplete={() => {}}
          />
          {isLatestVersion && (
            <HelperTool
              design3D={design3D}
              selectedObject={helperToolObject}
              moveHandler={moveHandler}
              setShowSavePopup={setShowSavePopup}
              setCatalogName={setCatalogName}
              setError={setError}
            />
          )}
        </>
      )}
      <ContextMenu design3D={design3D} canEdit={isLatestVersion} />
      <MultiSelect design3D={design3D} canEdit={isLatestVersion} />
      <ItemList design3D={design3D} />
      <ShortcutsHelp />
      <Onboarding />
      <EstimatePanel />
      {showSavePopup && (
        <SaveToLibraryPopup
          catalogName={catalogName}
          error={error}
          onCatalogNameChange={(name) => {
            setCatalogName(name);
            setError(null);
          }}
          onSave={handleConfirmSave}
          onClose={() => setShowSavePopup(false)}
        />
      )}
    </div>
  );
};

export default Design;
