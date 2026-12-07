import { PhinxMiniLoader } from '@/components/common/PhinxLoader';
import InputField from '@/components/inputfields/InputField';
import {
  CENTER_STUDY_TABLE,
  DINNER_TABLE,
  FLOWER,
  FRIDGE,
  MICROWAVE,
  SOFA,
  STOVE,
  TV,
} from '@/glbPaths';
import { API_ENDPOINT } from '@/services/ApiEndPoints';
import commonService from '@/services/CommonService';
import { assets } from '@/svgPaths';
import { OrbitControls, Stage, useGLTF } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { LuMinus, LuPackagePlus, LuPlus } from 'react-icons/lu';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import * as THREE from 'three';
import { removeExistingLines } from '../design/index';
import {
  addDoorOnInvisibleBox,
  addDoubleDoorOnInvisibleBox,
  addDrawersOnInvisibleBox,
  addHorizontalPlanksInsideBox,
  addLShapeObjectToBox,
  addSideObjectToCupboard,
  addVerticalPlanksToBox,
} from '../design/scene';
import { hideFullScreenLoader, showFullScreenLoader } from '../handler/items';
import { GLBLoader, prefetchModel } from '../helper/glbLoader';
import { useAppDispatch } from '../hooks';
import { ToolbarProps } from '../interface';
import {
  DIRECTION_TYPES,
  GEOMETRY,
  INVISIBLE_BOXES,
  MATERIAL_TYPES,
  MeshObjectData,
  OBJECT_TYPES,
  PART_TYPES,
} from '../sceneCreator/interface';
import { buildReadyUnit, READY_CATEGORY, readyMenuItems } from '../library/readyUnits';
import { SyncManager } from '../sceneCreator/syncState';
import { formatEnumLabel } from '../sceneCreator/utils';
import { store } from '../store';
import { setCatalogItems } from '../store/catalogSlice';
import {
  addObjects,
  setHoverdMesh,
  setSelectedChildObject,
  toggleMeasurement,
  toggleQuickHide,
  toggleWallDrawing,
} from '../store/dataSlice';
import { selectIsLatestVersion } from '../store/selectors';
import { CustomToast } from '../utils/CustomToast';
import { gettingDesignID } from '../utils/routeIds';
import { Datastate, IconMap } from './interface';
import { useCatalogPicks } from './useCatalogPicks';
import styles from './toolbar.module.css';

const MODEL_CATEGORY_TO_ITEMS: Record<string, any[]> = {
  Sofa: SOFA,
  Fridge: FRIDGE,
  Stove: STOVE,
  TV: TV,
  'Dinner Table': DINNER_TABLE,
  Flower: FLOWER,
  Microwave: MICROWAVE,
  'Study Table': CENTER_STUDY_TABLE,
};

const resolveAssetUrl = (path: string | null | undefined): string => {
  if (!path) return '';
  if (path.startsWith('http') || path.startsWith('data:')) {
    return path;
  }
  if (path.startsWith('/assets/') || path.startsWith('/glb/')) {
    return path;
  }
  const apiBase = process.env.NEXT_PUBLIC_PUBLIC_API || '';
  const cleanBase = apiBase.endsWith('/') ? apiBase.slice(0, -1) : apiBase;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  return `${cleanBase}${cleanPath}`;
};

const shouldUseStandaloneModelFlow = (item: MeshObjectData | any): boolean => {
  if (!item?.path) return false;
  if (item?.type === OBJECT_TYPES.MODEL) return true;

  // Parts and non-model object types should continue with SyncManager/invisible-box flow
  // even if backend payload includes a model file path for attached hardware.
  if (item?.type && Object.values(PART_TYPES).includes(item.type)) return false;
  if (item?.type && Object.values(OBJECT_TYPES).includes(item.type)) return false;

  // Keep static toolbar GLB assets (e.g. Sofa/Fridge) on model flow.
  return true;
};

const GltfModel = ({
  url,
  onLoad,
}: {
  url: string;
  onLoad?: (dims: { width: number; height: number; depth: number }) => void;
}) => {
  const { scene } = useGLTF(url);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    if (!scene || !onLoad || hasLoadedRef.current) return;

    const timer = setTimeout(() => {
      const size = new THREE.Vector3();
      new THREE.Box3().setFromObject(scene).getSize(size);

      const isLikelyMM = size.x > 10 || size.z > 10;
      const multiplier = isLikelyMM ? 0.1 : 100;

      onLoad({
        width: Math.round(size.x * multiplier),
        height: Math.round(size.y * multiplier),
        depth: Math.round(size.z * multiplier),
      });
      hasLoadedRef.current = true;
    }, 300);

    return () => clearTimeout(timer);
  }, [scene, onLoad]);

  useEffect(() => {
    hasLoadedRef.current = false;
  }, [url]);

  return <primitive object={scene} />;
};

const ModelViewerComponent = ({
  file,
  onCanvasReady,
  onModelLoad,
}: {
  file: File | null;
  onCanvasReady: (gl: THREE.WebGLRenderer) => void;
  onModelLoad: (dims: { width: number; height: number; depth: number }) => void;
}) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return (
    <div className={styles.modelViewerPreview}>
      {url ? (
        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center text-slate-400">
              <PhinxMiniLoader label="Loading model…" />
            </div>
          }
        >
          <Canvas
            key={url}
            shadows
            camera={{ position: [5, 5, 5], fov: 25 }}
            gl={{ preserveDrawingBuffer: true, antialias: true }}
            onCreated={({ gl }) => {
              if (onCanvasReady) onCanvasReady(gl);
            }}
          >
            <Stage intensity={0.7} environment="city" adjustCamera={0.8}>
              <GltfModel url={url} onLoad={onModelLoad} />
            </Stage>
            <OrbitControls makeDefault minDistance={0.1} maxDistance={50} />
          </Canvas>
        </Suspense>
      ) : (
        <div className={styles.noModelPlaceholder}>
          <p>Model preview will appear here.</p>
        </div>
      )}
    </div>
  );
};

const Toolbar: React.FC<ToolbarProps> = ({ threeDView, onViewModeChange, viewMode }) => {
  const dispatch = useAppDispatch();
  const state = useSelector((state: { data: Datastate }) => state.data);
  const isQuickHideActive = state.isQuickHideActive;
  const isMeasurementActive = state.isMeasurementActive;
  const isWallDrawingActive = state.isWallDrawingActive;
  const isLatestVersion = useSelector(selectIsLatestVersion);
  const [activeOption, setActiveOption] = useState('Home');
  const [isToolOpen, setIsToolOpen] = useState(true);
  const [activeOptionName, setActiveOptionName] = useState('Home');
  const prefetchTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Clear prefetch timer on unmount
  useEffect(() => {
    return () => {
      if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current);
    };
  }, []);

  // When parent switches to 2d view, ensure toolbar shows Home and close any secondary panels
  useEffect(() => {
    if (viewMode === '2d') {
      // Show primary Home panel
      setActiveOption('Home');
      setActiveOptionName('Home');
      setIsToolOpen(true);

      // Close any open submenus or popups to avoid secondary panels appearing
      setcatalogMenu(false);
      setSelectedFurnitureCategory(null);
      setAddPartPopup(false);
      setSelectedCabinetItem(null);
      setQuantityValue(1);
      setIsModelOpen(false);
    }
  }, [viewMode]);

  const [catalogMenu, setcatalogMenu] = useState(false);
  const [cabinetItems, setCabinetItems] = useState<MeshObjectData[][]>([]);
  const [addPartPopup, setAddPartPopup] = useState(false);
  const [selectedCabinetItem, setSelectedCabinetItem] = useState<MeshObjectData | null>(null);
  const [quantityValue, setQuantityValue] = useState(1);
  const [selectedFurnitureCategory, setSelectedFurnitureCategory] = useState<string | null>(null);
  const [popupPosition, setPopupPosition] = useState({ x: 0, y: 0 });
  const [showUploadPopup, setShowUploadPopup] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadData, setUploadData] = useState({
    name: '',
    width: 0,
    height: 0,
    depth: 0,
    file: null as File | null,
  });
  const [isModelOpen, setIsModelOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const { tab, setTab, favourites, toggleFavourite, addRecent, applyTab } = useCatalogPicks();
  const previewRendererRef = useRef<THREE.WebGLRenderer | null>(null);

  /** Change the active toolbar option and open its tools */
  const handleOptionClick = (option: string, name: string) => {
    setIsToolOpen(true);
    setActiveOptionName(name);
    setActiveOption(option);
  };

  /** Set popup position based on submenu button click */
  const handleSubmenuClick = (event: React.MouseEvent) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setPopupPosition({ x: rect.right + 12, y: rect.top + 55 });
  };

  /** Close the all popup which is open in toolbar */
  const closePopup = () => {
    setAddPartPopup(false);
    setSelectedCabinetItem(null);
    setQuantityValue(1);
    setShowUploadPopup(false);
    setUploadData({ name: '', width: 0, height: 0, depth: 0, file: null });
  };

  const handleModelLoad = React.useCallback(
    (dims: { width: number; height: number; depth: number }) => {
      setUploadData((prev) => {
        // Only update if values have actually changed to prevent render loops
        if (prev.width === dims.width && prev.height === dims.height && prev.depth === dims.depth) {
          return prev;
        }
        return {
          ...prev,
          width: dims.width,
          height: dims.height,
          depth: dims.depth,
        };
      });
    },
    []
  );

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!uploadData.name) {
      toast.error('Please enter a model name before saving.');
      return;
    }

    if (!uploadData.file) {
      toast.error('Please upload a GLB file before saving.');
      return;
    }

    const designId = gettingDesignID();
    if (!designId) {
      toast.error('Design ID not found. Please ensure you are in a design session.');
      return;
    }

    setIsUploading(true);

    try {
      const formData = new FormData();
      const metadata = {
        name: uploadData.name,
        type: 'model',
        is_main: true,
        dimensions: {
          width: Number(uploadData.width) / 1000,
          height: Number(uploadData.height) / 1000,
          depth: Number(uploadData.depth) / 1000,
        },
        position: { x: 0, y: 1, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        data: {
          category: selectedFurnitureCategory,
        },
        material: [
          {
            name: `${uploadData.name} Material`,
            type: 'Miscellaneous',
            properties: {
              model_file: null,
            },
          },
        ],
      };

      const payload: Record<string, any> = {
        design_id: designId,
        metadata: JSON.stringify(metadata),
        model_file: uploadData.file,
      };

      if (previewRendererRef.current) {
        const thumbnailBase64 = previewRendererRef.current.domElement.toDataURL('image/png');
        payload.image = await (await fetch(thumbnailBase64)).blob();
      }

      Object.entries(payload).forEach(([key, value]) => {
        if (value) {
          if (key === 'image') {
            formData.append(key, value, `${uploadData.name}_thumbnail.png`);
          } else {
            formData.append(key, value);
          }
        }
      });

      const response = await commonService.post(
        API_ENDPOINT.CREATE_LIBRARY_CATALOGS(true),
        formData
      );

      if (response.status === 201) {
        toast.success('Model uploaded successfully');
        closePopup();
        fetchCabinetItem();
      } else {
        toast.error('Failed to upload model');
      }
    } catch (error) {
      console.error(error);
      toast.error('An error occurred during upload');
    } finally {
      setIsUploading(false);
    }
  };

  const handleUploadFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];

    if (file && file.size > 20 * 1024 * 1024) {
      toast.error('File size exceeds 20MB limit');
      e.target.value = '';
      return;
    }

    setUploadData((prev) => ({ ...prev, file: file || null }));
  };

  const options = [{ option: 'Home', name: 'Home', icon: assets.img1 }];

  const fetchCabinetItem = async () => {
    const cabinetResponse: { status: number; data: MeshObjectData[][] } = await commonService.get(
      API_ENDPOINT.GET_CATALOG_ITEMS
    );
    if (cabinetResponse.status === 200 && Array.isArray(cabinetResponse.data)) {
      if (process.env.NEXT_PUBLIC_DEBUG === 'true') {
        console.log(cabinetResponse.data, 'cabinetResponse.data');
      }
      setCabinetItems(cabinetResponse.data);
      // Store in Redux so other components (e.g. L-shape tool) can access catalog material data
      store.dispatch(setCatalogItems(cabinetResponse.data));
    }
  };

  useEffect(() => {
    const handleCatalogUpdate = () => {
      fetchCabinetItem();
    };

    window.addEventListener('catalog-updated', handleCatalogUpdate);
    return () => {
      window.removeEventListener('catalog-updated', handleCatalogUpdate);
    };
  }, []);

  const regenerateGroupIds = (group: MeshObjectData[]): MeshObjectData[] => {
    const idMap = new Map<string, string>();

    group.forEach((item) => {
      idMap.set(item.id, crypto.randomUUID());
    });
    return group.map((item) => {
      const newId = idMap.get(item.id)!;

      return {
        ...item,
        id: newId,
        parent:
          item.parent !== null && item.parent !== undefined
            ? (idMap.get(item.parent) ?? item.parent)
            : undefined,
      };
    });
  };

  /** Handle selection of a cabinet item from toolbar submenu */
  const handleCabinetItemSelect = async (
    event: React.MouseEvent,
    item: MeshObjectData | any,
    dropAt?: THREE.Vector3 // floor point when the item was dragged into the room
  ) => {
    addRecent(item.id);
    if (shouldUseStandaloneModelFlow(item)) {
      if (!threeDView || !threeDView.scene) return;

      await showFullScreenLoader(`Loading ${item.name}...`);
      try {
        // Set realistic target dimensions (in meters) based on category
        let targetSize = { width: 0.12, height: 0.12, depth: 0.12 };

        // Determine category from path and set appropriate realistic dimensions
        if (item.path.includes('/sofa/')) {
          // Sofas: typically 2m wide, 0.8m tall, 0.9m deep
          targetSize = { width: 4.0, height: 0.8, depth: 0.9 };
        } else if (item.path.includes('/fridge/')) {
          // Fridges: typically 0.7m wide, 1.7m tall, 0.7m deep
          targetSize = { width: 0.8, height: 1.7, depth: 0.7 };
        } else if (item.path.includes('/stove/')) {
          // Stoves: typically 0.6m wide, 0.9m tall, 0.6m deep
          targetSize = { width: 0.15, height: 0.15, depth: 0.15 };
        } else if (item.path.includes('/tv/')) {
          // TVs: typically 1.2m wide, 0.7m tall, 0.1m deep
          targetSize = { width: 1.2, height: 0.7, depth: 0.1 };
        } else if (item.path.includes('/dinnertable/')) {
          // Dinner tables: typically 1.5m wide, 0.75m tall, 0.9m deep
          targetSize = { width: 2.0, height: 1.0, depth: 0.9 };
        } else if (item.path.includes('/flower/')) {
          // Flower pots: typically 0.3m wide, 0.4m tall, 0.3m deep
          targetSize = { width: 0.3, height: 0.4, depth: 0.3 };
        } else if (item.path.includes('/microwave/')) {
          // Microwaves/toasters: typically 0.5m wide, 0.3m tall, 0.4m deep
          targetSize = { width: 0.5, height: 0.3, depth: 0.4 };
        } else if (item.path.includes('/table/')) {
          // Study/center tables: typically 1.2m wide, 0.75m tall, 0.6m deep
          targetSize = { width: 1.2, height: 0.75, depth: 0.6 };
        } else {
          // Check for dynamic models with dimensions in data
          try {
            const itemData = item.data
              ? typeof item.data === 'string'
                ? JSON.parse(item.data)
                : item.data
              : null;
            if (itemData?.dimensions) {
              targetSize = itemData.dimensions;
            }
          } catch (_err) {
            console.error('Error parsing item data', _err);
          }
        }

        // Configuration for realistic dimensions based on item keywords
        const REALISTIC_DIMENSIONS: Record<
          string,
          { width: number; height: number; depth: number }
        > = {
          sofa: { width: 2.0, height: 0.8, depth: 0.9 },
          fridge: { width: 0.8, height: 1.7, depth: 0.7 },
          stove: { width: 0.6, height: 0.9, depth: 0.6 },
          tv: { width: 1.2, height: 0.7, depth: 0.1 },
          'dinner table': { width: 1.5, height: 0.75, depth: 0.9 },
          flower: { width: 0.3, height: 0.4, depth: 0.3 },
          microwave: { width: 0.5, height: 0.3, depth: 0.4 },
          'study table': { width: 1.2, height: 0.75, depth: 0.6 },
          table: { width: 1.2, height: 0.75, depth: 0.6 },
        };

        const itemPath = item.path.toLowerCase();
        const itemDataStr = (
          item.data ? (typeof item.data === 'string' ? item.data : JSON.stringify(item.data)) : ''
        ).toLowerCase();

        // Find matching category
        const categoryKey = Object.keys(REALISTIC_DIMENSIONS).find(
          (key) => itemPath.includes(key.replace(' ', '')) || itemDataStr.includes(key)
        );

        if (categoryKey) {
          targetSize = REALISTIC_DIMENSIONS[categoryKey];
        } else {
          // Check for dynamic models with dimensions in data
          try {
            const itemData = item.data
              ? typeof item.data === 'string'
                ? JSON.parse(item.data)
                : item.data
              : null;
            if (itemData?.dimensions) {
              targetSize = itemData.dimensions;
            }
          } catch (_err) {
            console.error('Error parsing item data', _err);
          }
        }

        const activePath = resolveAssetUrl(item.path);
        const model = await GLBLoader(activePath, item.name, targetSize);
        let position: THREE.Vector3 | null = null;

        if (model) {
          model.userData.objectId = item.id;
          model.userData.isGLB = true;

          model.traverse((child) => {
            child.userData.objectId = item.id;
            child.userData.isGLB = true;
            if (child instanceof THREE.Mesh) {
              child.userData.type = OBJECT_TYPES.MODEL;
              child.name = `Model_Child_${child.id}`;
            }
          });

          // Position at center and perfectly on top of floor (y = 0)
          // We calculate the bbox to find the exact bottom offset
          const box = new THREE.Box3().setFromObject(model);

          // The floor mesh generated by FloorManager in 2dmodel/walls is placed at Y=0.01
          // to prevent z-fighting with the grid.
          // Because the model is already mathematically centered at local (0,0,0) from GLBLoader
          // (meaning its bottom is resting at -actualHeight / 2), we just push it up by
          // actualHeight / 2 + 0.01 directly onto its existing centered position instead of overwriting .set()!
          const actualHeight = box.max.y - box.min.y;
          model.position.y += 0.01 + actualHeight / 2;

          threeDView.scene.add(model);

          // Proactively start dragging the new model for better placement
          if (dropAt) {
            model.position.set(dropAt.x, model.position.y, dropAt.z);
            position = model.position.clone();
          } else if (threeDView.moveHandler) {
            hideFullScreenLoader();
            position = await threeDView.moveHandler.startDragging(model);
          }

          const finalPos = position || { x: 0, y: model.position.y, z: 0 };

          const itemData = {
            ...item,
            id: item.id,
            type: OBJECT_TYPES.MODEL,
            name: item.name,
            dimensions: targetSize,
            position: {
              x: finalPos.x,
              y: finalPos.y,
              z: finalPos.z,
            },
            material: [],
          };
          store.dispatch(addObjects([itemData]));

          if (threeDView.renderer && threeDView.camera) {
            threeDView.renderer.render(threeDView.scene, threeDView.camera);
          }
        }
      } catch (error) {
        console.error('Error loading GLB model:', error);
        toast.error(`Failed to load ${item.name}`);
      } finally {
        hideFullScreenLoader();
      }
      return;
    }

    if (item.readyKey) {
      const parts = buildReadyUnit(item.readyKey, cabinetItems, dropAt);
      if (!parts) {
        toast.error('Add at least one cabinet to the library first: its materials are used.');
        return;
      }
      await new SyncManager(parts, threeDView).syncData();
      return;
    }

    if (Object.values(OBJECT_TYPES).includes(item.type)) {
      const fullGroup = cabinetItems.find((group) => group.some((g) => g.id === item.id));

      if (fullGroup) {
        const clonedGroupWithNewIds = regenerateGroupIds(fullGroup);
        if (dropAt) {
          // Only the root moves: the parts are placed relative to it.
          const ids = new Set(clonedGroupWithNewIds.map((g) => g.id));
          clonedGroupWithNewIds.forEach((g, i) => {
            if (g.parent && ids.has(g.parent)) return;
            clonedGroupWithNewIds[i] = {
              ...g,
              position: { ...g.position, x: dropAt.x, z: dropAt.z },
            } as MeshObjectData;
          });
        }
        const syncManager = new SyncManager(clonedGroupWithNewIds, threeDView);
        await syncManager.syncData();
      } else if (item.type === OBJECT_TYPES.PLATFORM) {
        const newId = crypto.randomUUID();
        const platformItem: MeshObjectData = {
          ...item,
          id: newId,
          position: { x: dropAt?.x ?? 0, y: 0.9144, z: dropAt?.z ?? 0 }, // Default height (3 feet)
          dimensions: { width: 100, height: 5, depth: 60 }, // Default dimensions (CM)
          scale: { x: 0.01, y: 0.01, z: 0.01 },
        };
        const syncManager = new SyncManager(platformItem, threeDView);
        await syncManager.syncData();
      } else if (item.type === OBJECT_TYPES.SINK) {
        const newId = crypto.randomUUID();
        const sinkItem: MeshObjectData = {
          ...item,
          id: newId,
          position: { x: dropAt?.x ?? 0, y: 0.965, z: dropAt?.z ?? 0 }, // Slightly above default platform height
          dimensions: { width: 60, height: 20, depth: 40 }, // Default dimensions (CM)
          scale: { x: 0.01, y: 0.01, z: 0.01 },
        };
        const syncManager = new SyncManager(sinkItem, threeDView);
        await syncManager.syncData();
      }
    } else {
      if (['door', 'Sliding Door', PART_TYPES.DOUBLE_DOOR].includes(item.type)) {
        setSelectedCabinetItem(item);
        onAddItems(item, 1);
      } else {
        setSelectedCabinetItem(item);
        setQuantityValue(1);
        setAddPartPopup(true);
      }
      handleSubmenuClick(event);
    }
  };

  // Drag a cabinet or model from the catalogue and drop it where it should stand.
  // Parts (doors, planks...) go into a selected box, so they are still added by clicking.
  const dragItemRef = useRef<any>(null);
  const dropItemRef = useRef(handleCabinetItemSelect);
  dropItemRef.current = handleCabinetItemSelect;

  const canDragIntoRoom = (item: any) =>
    shouldUseStandaloneModelFlow(item) || Object.values(OBJECT_TYPES).includes(item.type);

  useEffect(() => {
    const canvas = threeDView?.renderer?.domElement;
    if (!canvas || !threeDView?.camera) return;

    const onDragOver = (e: DragEvent) => {
      if (dragItemRef.current) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const item = dragItemRef.current;
      dragItemRef.current = null;
      if (!item) return;
      e.preventDefault();

      const rect = canvas.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, threeDView.camera);
      const point = raycaster.ray.intersectPlane(
        new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
        new THREE.Vector3()
      );
      if (!point) {
        toast.error('Drop the item on the floor.');
        return;
      }
      dropItemRef.current(e as unknown as React.MouseEvent, item, point);
    };

    canvas.addEventListener('dragover', onDragOver);
    canvas.addEventListener('drop', onDrop);
    return () => {
      canvas.removeEventListener('dragover', onDragOver);
      canvas.removeEventListener('drop', onDrop);
    };
  }, [threeDView]);

  const handleSideObjectAdd = async (direction: string) => {
    if (!selectedCabinetItem) return;

    const scene = threeDView!.scene;
    let targetBox: THREE.Mesh | null = null;
    const selectedChildObject = store.getState().data.selectedObject;

    scene.traverse((obj) => {
      if (obj.userData.objectId === selectedChildObject) {
        targetBox = obj as THREE.Mesh;
      }
    });

    if (!targetBox) {
      toast(
        ({ closeToast }) => (
          <CustomToast
            appearance="error"
            message="Please select a cupboard first"
            closeToast={closeToast}
          />
        ),
        {
          position: 'top-center',
          autoClose: 5000,
          hideProgressBar: false,
          closeButton: false,
          icon: false,
          className:
            '!overflow-hidden !rounded-[0.75rem] !border !border-[var(--primary-color)] !bg-white !p-0 !min-h-0',
          style: { padding: 0, minHeight: 'auto' },
        }
      );
      return;
    }

    // Check if cupboard is main
    const mesh = targetBox as THREE.Mesh;
    const isMain = mesh.userData.isMain || mesh.userData.type === 'cupboard';
    // Explicitly reject walls and floors which also share isMain=true
    const isWallOrFloor = mesh.userData.type === 'wall' || mesh.userData.type === 'floor';
    // User said: "These objects should work only when a cupboard (is_main: true) is selected."
    // Also: "Do not show the 'Please select a blank box' error"

    if (!isMain || isWallOrFloor) {
      toast(
        ({ closeToast }) => (
          <CustomToast
            appearance="error"
            message="Please select a main cupboard"
            closeToast={closeToast}
          />
        ),
        {
          position: 'top-center',
          autoClose: 5000,
          hideProgressBar: false,
          closeButton: false,
          icon: false,
          className:
            '!overflow-hidden !rounded-[0.75rem] !border !border-[var(--primary-color)] !bg-white !p-0 !min-h-0',
          style: { padding: 0, minHeight: 'auto' },
        }
      );
      return;
    }

    await addSideObjectToCupboard(
      scene,
      targetBox,
      selectedCabinetItem.type,
      direction,
      selectedCabinetItem
    );

    setAddPartPopup(false);
    setSelectedCabinetItem(null);
    dispatch(setSelectedChildObject(null));
    removeExistingLines();
  };

  const onAddItems = async (overrideItem?: any, overrideQuantity?: number) => {
    // Ensure overrideItem is a valid item object (has 'type' and 'id') and not a React event
    const isValidItem =
      overrideItem &&
      overrideItem.type &&
      overrideItem.id &&
      typeof overrideItem.preventDefault !== 'function';
    const itemToAdd = isValidItem ? overrideItem : selectedCabinetItem;
    if (!itemToAdd) {
      console.error('No cabinet item selected');
      return;
    }
    setAddPartPopup(false);

    const quantity =
      overrideQuantity !== undefined ? overrideQuantity : parseInt(quantityValue.toString(), 10);
    const num = quantity;

    if (!Number.isFinite(num) || num <= 0) {
      return;
    }

    const scene = threeDView!.scene;
    let targetBox: THREE.Mesh | null = null;
    const selectedChildObject = store.getState().data.selectedChildObject
      ? store.getState().data.selectedChildObject
      : store.getState().data.selectedObject;

    scene.traverse((obj) => {
      if (obj.userData.objectId === selectedChildObject) {
        targetBox = obj as THREE.Mesh;
      }
    });

    const itemType = itemToAdd.type;
    const itemName = itemToAdd.name;

    const showErrorToast = (message: string) => {
      toast(
        ({ closeToast }) => (
          <CustomToast appearance="error" message={message} closeToast={closeToast} />
        ),
        {
          position: 'top-center',
          autoClose: 5000,
          hideProgressBar: false,
          closeButton: false,
          icon: false,
          className:
            '!overflow-hidden !rounded-[0.75rem] !border !border-[var(--primary-color)] !bg-white !p-0 !min-h-0',
          style: { padding: 0, minHeight: 'auto' },
        }
      );
    };

    if (
      (targetBox! as THREE.Mesh)?.userData.type !== INVISIBLE_BOXES.INVISIBLE_BOX &&
      ![PART_TYPES.DOOR, PART_TYPES.DOUBLE_DOOR, 'Sliding Door'].includes(itemType)
    ) {
      showErrorToast('Please select a blank box');
      return;
    }

    if (!targetBox) {
      showErrorToast('Target box not found!');
      return;
    }

    // If we're adding a door and the selected object isn't an invisible box (compartment),
    // try to add the door to the whole cupboard instead of the specific child plank they clicked on.
    if (
      [PART_TYPES.DOOR, PART_TYPES.DOUBLE_DOOR, 'Sliding Door'].includes(itemType) &&
      (targetBox as THREE.Mesh).userData.type !== INVISIBLE_BOXES.INVISIBLE_BOX
    ) {
      let cupboardMesh: any = targetBox;
      while (cupboardMesh && !cupboardMesh.userData?.isMain && cupboardMesh.parent) {
        cupboardMesh = cupboardMesh.parent;
      }
      if (cupboardMesh && cupboardMesh.userData?.isMain) {
        targetBox = cupboardMesh as THREE.Mesh;
      }
    }

    if ([PART_TYPES.DOOR, PART_TYPES.DOUBLE_DOOR, 'Sliding Door'].includes(itemType)) {
      if (
        itemType === PART_TYPES.DOUBLE_DOOR ||
        (itemType === PART_TYPES.DOOR && itemName === 'DOUBLE_DOOR')
      ) {
        const fullGroup = cabinetItems.find((group) => group.some((g) => g.id === itemToAdd?.id));
        await addDoubleDoorOnInvisibleBox(scene, targetBox, fullGroup ? fullGroup : []);
      } else {
        await addDoorOnInvisibleBox(scene, targetBox, itemToAdd);
      }
    } else if (itemType === 'drawer') {
      const fullGroup = cabinetItems.find((group) => group.some((g) => g.id === itemToAdd.id));
      await addDrawersOnInvisibleBox(scene, targetBox, num, fullGroup ? fullGroup : []);
    } else if (itemType === 'plank') {
      const nameLower = (itemName || '').toLowerCase();
      if (nameLower.includes('vertical')) {
        await addVerticalPlanksToBox(scene, targetBox, num, itemToAdd);
      } else if (nameLower.includes('horizontal')) {
        await addHorizontalPlanksInsideBox(scene, targetBox, num, itemToAdd);
      }
    } else if (
      itemType === PART_TYPES.L_SHAPE_OBJECT ||
      (itemName || '').toLowerCase().includes('l-shape')
    ) {
      await addLShapeObjectToBox(scene, targetBox, itemToAdd);
    }

    setAddPartPopup(false);
    setSelectedCabinetItem(null);
    setQuantityValue(1);
    dispatch(setSelectedChildObject(null));
    dispatch(setHoverdMesh(null));
    removeExistingLines();
  };

  const homeTools = [
    {
      option: 'Furniture',
      icon: assets.homefurniture,
      onClick: () => {
        if (activeOption !== 'Furniture') {
          setActiveOption('Furniture');
          setActiveOptionName('Furniture');
          if (onViewModeChange) {
            onViewModeChange('3d');
          }
          fetchCabinetItem();
        }
      },
      isActive: catalogMenu,
      disabled: !isLatestVersion,
    },
    {
      option: 'Quick Hide',
      icon: assets.quickhide,
      onClick: () => {
        dispatch(toggleQuickHide(!isQuickHideActive));
        if (onViewModeChange && !isQuickHideActive) {
          onViewModeChange('3d');
        }
        setcatalogMenu(false);
      },
      isActive: isQuickHideActive,
      disabled: false,
    },
    {
      option: 'Measure',
      icon: assets.mesurment,
      onClick: () => {
        dispatch(toggleMeasurement(!isMeasurementActive));
        if (onViewModeChange && !isMeasurementActive) {
          onViewModeChange('3d');
        }
        setcatalogMenu(false);
      },
      isActive: isMeasurementActive,
      disabled: false,
    },
    {
      option: 'Wall',
      icon: assets.wall,
      onClick: () => {
        dispatch(toggleWallDrawing(!isWallDrawingActive));
        if (onViewModeChange && !isWallDrawingActive) {
          onViewModeChange('2d');
        }
        setcatalogMenu(false);
      },
      isActive: isWallDrawingActive,
      disabled: !isLatestVersion,
    },
  ];

  const furnitureTools = [
    { option: READY_CATEGORY, icon: assets.cabinet_svg },
    { option: 'Kitchen', icon: assets.kitchen },
    { option: 'Cabinet', icon: assets.cabinet_svg },
    { option: 'Parts', icon: assets.part_icon },
    { option: 'Model', icon: assets.homefurniture, isExpandable: true },
  ];

  const modelSubmenuItems = [
    { option: 'Sofa', icon: '/assets/3dmodel/toolbar/glb_icons/sofa.svg' },
    { option: 'Fridge', icon: '/assets/3dmodel/toolbar/glb_icons/fridge.svg' },
    { option: 'Stove', icon: '/assets/3dmodel/toolbar/glb_icons/stove.svg' },
    { option: 'TV', icon: '/assets/3dmodel/toolbar/glb_icons/tv.svg' },
    { option: 'Dinner Table', icon: '/assets/3dmodel/toolbar/glb_icons/dinner-table.svg' },
    { option: 'Flower', icon: '/assets/3dmodel/toolbar/glb_icons/flower.svg' },
    { option: 'Microwave', icon: '/assets/3dmodel/toolbar/glb_icons/microwave.svg' },
    { option: 'Study Table', icon: '/assets/3dmodel/toolbar/glb_icons/study-table.svg' },
  ];

  const getFilteredCabinetItems = (category: string) => {
    if (category === READY_CATEGORY) {
      const q = searchQuery.toLowerCase();
      return readyMenuItems().filter((item) => item.name.toLowerCase().includes(q));
    }
    const categoryFilters: Record<string, string[]> = {
      Parts: Object.values(PART_TYPES),
      Cabinet: Object.values(OBJECT_TYPES),
      Kitchen: [OBJECT_TYPES.PLATFORM],
      'Kitchen Cabinet': Object.values(OBJECT_TYPES),
      'Kitchen Cabinet Parts': [...Object.values(PART_TYPES), ...Object.values(OBJECT_TYPES)],
    };

    const allowedTypes = categoryFilters[category] || [];

    // Find dynamic models from database
    const dynamicModels = cabinetItems
      .map((item: any) => (item && item.length > 0 ? item[0] : null))
      .filter((item: any) => {
        if (!item || item.type !== OBJECT_TYPES.MODEL) return false;
        try {
          const itemData = typeof item.data === 'string' ? JSON.parse(item.data) : item.data;

          // Set path from various possible locations in the response
          const modelFile =
            item.model_file ||
            item.material?.[0]?.properties?.model_file ||
            item.material?.[0]?.model_file ||
            item.properties?.model_file;

          if (modelFile && !item.path) {
            item.path = resolveAssetUrl(modelFile);
          }

          return itemData?.category === category;
        } catch {
          return false;
        }
      });

    let finalResult = [];

    if (category === 'Kitchen') {
      const baseItems = [
        {
          id: 'platform-default',
          name: 'Platform',
          type: OBJECT_TYPES.PLATFORM,
          geometryType: GEOMETRY.BOX_GEOMETRY,
          dimensions: { width: 100, height: 5, depth: 60 },
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 0.01, y: 0.01, z: 0.01 },
          material: [
            {
              id: crypto.randomUUID(),
              name: 'Platform Material',
              type: MATERIAL_TYPES.MISCELLANEOUS,
              properties: {
                model: false,
                unit_of_issue: 'Each',
                default_cost: 0,
                sell_price: 0,
                default_markup: 0,
                sales_tax: false,
                default_tax_rate: 0,
                waste: 0,
                estimate: false,
                model_file: null,
              },
              textures: [],
            },
          ],
        },
        {
          id: 'sink-default',
          name: 'Sink',
          type: OBJECT_TYPES.SINK,
          geometryType: GEOMETRY.BOX_GEOMETRY,
          dimensions: { width: 60, height: 20, depth: 40 },
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 0.01, y: 0.01, z: 0.01 },
          material: [
            {
              id: crypto.randomUUID(),
              name: 'Sink Material',
              type: MATERIAL_TYPES.MISCELLANEOUS,
              properties: {
                model: false,
                unit_of_issue: 'Each',
                default_cost: 0,
                sell_price: 0,
                default_markup: 0,
                sales_tax: false,
                default_tax_rate: 0,
                waste: 0,
                estimate: false,
                model_file: null,
              },
              textures: [],
            },
          ],
        },
      ];

      const otherItems = cabinetItems
        .map((item: any) => item[0])
        .filter((item: any) => allowedTypes.includes(item.type));
      finalResult = [...baseItems, ...otherItems, ...dynamicModels];
    } else {
      const staticItems: any[] = MODEL_CATEGORY_TO_ITEMS[category] ?? [];

      if (staticItems.length > 0) {
        finalResult = [...staticItems, ...dynamicModels];
      } else {
        const otherItems = cabinetItems
          .map((item: any) => item[0])
          .filter(
            (item: any) =>
              item && allowedTypes.includes(item.type) && item.type !== OBJECT_TYPES.MODEL
          );
        finalResult = [...otherItems, ...dynamicModels];
      }
    }

    if (!searchQuery) return finalResult;

    return finalResult.filter((item: any) =>
      item.name.toLowerCase().includes(searchQuery.toLowerCase())
    );
  };

  /** Open the Second Popup for selected furniture category */
  const handleFurnitureCategoryClick = (category: string) => {
    if (category === 'Model') {
      const nextOpenState = !isModelOpen;
      setIsModelOpen(nextOpenState);
      if (nextOpenState) {
        // If opening model list, close any active category panel
        setSelectedFurnitureCategory(null);
      }
      if (!nextOpenState) {
        setSelectedFurnitureCategory(null);
      }
      return;
    }

    // Check if the clicked category is a sub-model item
    const isModelSubItem = modelSubmenuItems.some((item) => item.option === category);

    // If clicking a primary category (not a sub-item of Model), close the Model expansion
    if (!isModelSubItem) {
      setIsModelOpen(false);
    }

    setSelectedFurnitureCategory(category === selectedFurnitureCategory ? null : category);
    setSearchQuery(''); // Reset search when switching categories
    setAddPartPopup(false);
    setSelectedCabinetItem(null);
    setQuantityValue(1);
  };

  /** Reset toolbar to Home option and clear selected states */
  const handleback = () => {
    setActiveOption('Home');
    setActiveOptionName('Home');
    setSelectedFurnitureCategory(null);
    setcatalogMenu(false);
    setAddPartPopup(false);
    setSelectedCabinetItem(null);
    setQuantityValue(1);
    setIsModelOpen(false);
  };

  const iconMap: IconMap = {
    drawer: assets.drawer,
    'Sliding Door': assets.door,
    door: assets.door_icon,
    'Horizontal Plank': assets.horizontal,
    'Vertical Plank': assets.vertical,
    plank: assets.vertical,
    Cabinet: assets.cabinet,
    cupboard: assets.cabinet,
    platform: assets.platform_icon,
    sink: assets.sink_icon,
    lShapeObject: assets.lshape,
    uShapeObject: assets.ushape,
  };

  return (
    <>
      <aside
        className={styles.aside}
        onDoubleClick={(e) => {
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
        }}
        onMouseDown={(e) => {
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
        }}
      >
        <div style={{ flexDirection: 'column', display: 'flex' }}>
          <div className={styles.group}>
            <img src={assets.phinxLogoLight} className={styles.projectLogo} alt="Toolbar Logo" />
          </div>
          <div className={styles.partLineGroup}>
            <img src={assets.tool_part_line} className={styles.partLine} alt="Toolbar Logo" />
          </div>
          <div className={styles.icon_style}>
            {options.map(({ option, name, icon }) => (
              <div
                key={option}
                onClick={() => handleOptionClick(option, name)}
                className={activeOption === option ? styles.icon_active : styles.icon}
              >
                <img src={icon} alt={`${option} Icon`} />
                <span>{name}</span>
              </div>
            ))}
          </div>
        </div>

        {isToolOpen && (
          <div className={styles.activegroup_tools_container}>
            <div className={styles.activegroup}>
              {activeOption !== 'furniture' && (
                <div
                  className={`${styles.activegroup_header} ${
                    options.some((item) => item.option === activeOption) ? styles.no_arrow : ''
                  }`}
                >
                  {!options.some((item) => item.option === activeOption) && (
                    <img src={assets.back} onClick={handleback} alt="Back" />
                  )}
                  <div className={styles.drawerTitle}>
                    <span className={styles.drawerEyebrow}>
                      {options.some((item) => item.option === activeOption)
                        ? 'Workbench'
                        : 'Add to room'}
                    </span>
                    <p>{activeOptionName}</p>
                  </div>
                </div>
              )}
              <img
                src={assets.tool_part_line}
                className={styles.active_tool_part_line}
                alt="active group"
              />
              {activeOption === 'Home' && (
                <div className={styles.activegroup_tools_group}>
                  {homeTools.map(({ option, icon, onClick, isActive, disabled }) => (
                    <div
                      key={option}
                      className={`${styles.toollistbox} ${isActive ? styles.activeItem : ''}`}
                      onClick={!disabled ? onClick : undefined}
                      style={{
                        cursor: disabled ? 'not-allowed' : 'pointer',
                        opacity: disabled ? 0.3 : 1,
                      }}
                      title={disabled ? 'Coming Soon' : option}
                    >
                      <div className={styles.activegroup_tools}>
                        <img src={icon} alt={`${option} Icon`} />
                      </div>
                      <span>{option}</span>
                      <div
                        className={`${styles.left_toolbarlist_arrow} ${
                          option === 'Furniture' ? styles.arrowAlways : styles.arrowHidden
                        }`}
                      >
                        <img src={assets.left_arrow} alt="arrow" />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {activeOption === 'Furniture' && (
                <div className={styles.activegroup_tools_group}>
                  {furnitureTools.map(({ option, icon, isExpandable }) => (
                    <React.Fragment key={option}>
                      <div
                        className={`${styles.furnitureItemslist} ${
                          selectedFurnitureCategory === option ? styles.activeItem : ''
                        } ${isExpandable && isModelOpen ? styles.activeItem : ''}`}
                        onClick={() => handleFurnitureCategoryClick(option)}
                        style={{ cursor: 'pointer' }}
                      >
                        <div className={styles.activegroup_tools}>
                          <img src={icon} alt={`${option} Icon`} />
                        </div>

                        <span>{option}</span>

                        <img
                          src={assets.left_arrow}
                          alt=""
                          className={styles.arrow}
                          style={{
                            transform:
                              isExpandable && isModelOpen
                                ? 'rotate(90deg)'
                                : selectedFurnitureCategory === option
                                  ? 'rotate(180deg)'
                                  : 'rotate(0deg)',
                          }}
                        />
                      </div>

                      {isExpandable && (
                        <div
                          className={`${styles.submenuContainer} ${isModelOpen ? styles.open : ''}`}
                        >
                          {modelSubmenuItems.map((subItem) => (
                            <div
                              key={subItem.option}
                              className={`${styles.dropdownItem} ${
                                selectedFurnitureCategory === subItem.option ? styles.active : ''
                              }`}
                              onClick={() => handleFurnitureCategoryClick(subItem.option)}
                            >
                              <div className={styles.activegroup_tools}>
                                <img src={subItem.icon} alt={`${subItem.option} Icon`} />
                              </div>
                              <span>{subItem.option}</span>
                              <img
                                src={assets.left_arrow}
                                alt=""
                                className={styles.arrow}
                                style={{
                                  transform:
                                    selectedFurnitureCategory === subItem.option
                                      ? 'rotate(180deg)'
                                      : 'rotate(0deg)',
                                }}
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Submenu Panel */}

        {selectedFurnitureCategory && isToolOpen && (
          <div
            className={styles.submenuPanel}
            onDoubleClick={(e) => {
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation();
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation();
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation();
            }}
          >
            <div className={styles.submenuHeader}>
              <div className={styles.submenuHeaderTitle}>
                <div className={styles.drawerTitle}>
                  <span className={styles.drawerEyebrow}>Catalogue</span>
                  <h3 className={styles.headerTitle}>
                    {selectedFurnitureCategory}
                    <span className={styles.submenuCount}>
                      {getFilteredCabinetItems(selectedFurnitureCategory).length}
                    </span>
                  </h3>
                </div>
                <img
                  src={assets.close}
                  alt="close"
                  className={styles.closeIcon}
                  onClick={() => setSelectedFurnitureCategory(null)}
                />
              </div>
              <div className={styles.searchWrapper}>
                <img src={assets.searchIcon} alt="search" className={styles.searchIcon} />
                <input
                  type="text"
                  className={styles.searchInput}
                  placeholder="search items..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {modelSubmenuItems.some((m) => m.option === selectedFurnitureCategory) && (
                  <button
                    className={styles.searchAddBtn}
                    onClick={() => setShowUploadPopup(true)}
                    title="Add new model"
                    type="button"
                  >
                    <img src={assets.plusIcon} alt="add" />
                  </button>
                )}
              </div>
              <img
                src={assets.tool_part_line}
                className={styles.active_tool_part_liness}
                alt="active group"
              />
            </div>
            <div className={styles.pickTabs} role="tablist">
              {(
                [
                  ['all', 'All'],
                  ['favourite', '★ Favourite'],
                  ['recent', 'Recent'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={tab === id ? styles.pickTabActive : styles.pickTab}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className={styles.submenuContent}>
              {applyTab(getFilteredCabinetItems(selectedFurnitureCategory)).map((item) => (
                <div
                  key={item.id}
                  className={styles.submenuItem}
                  draggable={canDragIntoRoom(item)}
                  onDragStart={(e) => {
                    dragItemRef.current = item;
                    e.dataTransfer.setData('text/plain', item.name);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onDragEnd={() => {
                    dragItemRef.current = null;
                  }}
                  onMouseEnter={() => {
                    if (item.path) {
                      // Debounce prefetch: only fetch if hovered for 50ms
                      if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current);
                      prefetchTimerRef.current = setTimeout(() => {
                        prefetchModel(item.path);
                      }, 50);
                    }
                  }}
                  onMouseLeave={() => {
                    if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCabinetItemSelect(e, item);
                  }}
                  title={item.description || item.name}
                >
                  <button
                    type="button"
                    className={favourites.includes(item.id) ? styles.starOn : styles.star}
                    aria-pressed={favourites.includes(item.id)}
                    title={
                      favourites.includes(item.id) ? 'Remove from favourites' : 'Add to favourites'
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavourite(item.id);
                    }}
                  >
                    ★
                  </button>
                  <span className={styles.submenuPlace} aria-hidden="true">
                    + Add
                  </span>
                  <img
                    src={
                      item.image
                        ? resolveAssetUrl(item.image)
                        : (item.type === OBJECT_TYPES.CUPBOARD || item.type === 'Cabinet'
                            ? `/assets/3dmodel/sidebar/${formatEnumLabel(item.name)}.png`
                            : iconMap[
                                item.type === PART_TYPES.PLANK
                                  ? formatEnumLabel(item.name)
                                  : item.type
                              ]) || assets.cabinet
                    }
                    onError={(e) => {
                      const fallback =
                        iconMap[
                          item.type === PART_TYPES.PLANK ? formatEnumLabel(item.name) : item.type
                        ] || assets.cabinet;
                      e.currentTarget.src = fallback;
                      e.currentTarget.onerror = null;
                    }}
                    alt={item.name}
                  />
                  <span>{formatEnumLabel(item.name)}</span>
                </div>
              ))}
              {applyTab(getFilteredCabinetItems(selectedFurnitureCategory)).length === 0 && (
                <div className={styles.noItems}>
                  {tab === 'favourite'
                    ? 'Click ★ on an item to keep it here.'
                    : tab === 'recent'
                      ? 'Items you add will show here.'
                      : `No items available for ${selectedFurnitureCategory}`}
                </div>
              )}
            </div>
          </div>
        )}
      </aside>
      {addPartPopup && selectedCabinetItem && (
        <div
          className={styles.createpopupOverlay}
          style={{ top: popupPosition.y, left: popupPosition.x }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
          }}
          onMouseDown={(e) => {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
          }}
        >
          <div
            className={
              selectedCabinetItem.type === PART_TYPES.L_SHAPE_OBJECT ||
              selectedCabinetItem.type === PART_TYPES.U_SHAPE_OBJECT
                ? styles.createpopupLShape
                : styles.createpopup
            }
          >
            <div className={styles.addHead}>
              <span className={styles.createicon}>
                <LuPackagePlus aria-hidden="true" />
              </span>
              <div className={styles.addHeadText}>
                <span className={styles.addEyebrow}>Add to room</span>
                <h2>Add {formatEnumLabel(selectedCabinetItem.name)}</h2>
              </div>
              <button
                type="button"
                className={styles.createclose}
                onClick={closePopup}
                aria-label="Close"
              >
                <img src={assets.close || '/placeholder.svg'} alt="" />
              </button>
            </div>
            {selectedCabinetItem.type === PART_TYPES.L_SHAPE_OBJECT ||
            selectedCabinetItem.type === PART_TYPES.U_SHAPE_OBJECT ? (
              <div className={styles.arrowContainer}>
                <p className={styles.arrowHint}>Which side should it extend to?</p>
                <div className={styles.compass}>
                  <button
                    className={`${styles.arrowButtons} ${styles.compassUp}`}
                    onClick={() => handleSideObjectAdd(DIRECTION_TYPES.TOP)}
                  >
                    <img src={assets.uparrow} alt="uparrow" />
                    Up
                  </button>
                  <button
                    className={`${styles.arrowButtons} ${styles.compassLeft}`}
                    onClick={() => handleSideObjectAdd(DIRECTION_TYPES.LEFT)}
                  >
                    <img src={assets.leftarrow} alt="leftarrow" />
                    Left
                  </button>
                  <span className={styles.compassCenter} aria-hidden="true" />
                  <button
                    className={`${styles.arrowButtons} ${styles.compassRight}`}
                    onClick={() => handleSideObjectAdd(DIRECTION_TYPES.RIGHT)}
                  >
                    <img src={assets.rightarrow} alt="rightarrow" />
                    Right
                  </button>
                  <button
                    className={`${styles.disableArrowButton} ${styles.compassDown}`}
                    disabled={true}
                  >
                    <img src={assets.downarrow} alt="downarrow" />
                    Down
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className={styles.create_right_side}>
                  <form
                    className={styles.qtyForm}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (quantityValue >= 1) onAddItems();
                    }}
                  >
                    <label className={styles.qtyLabel} htmlFor="add-to-room-qty">
                      Quantity
                    </label>
                    <div className={styles.qtyStepper}>
                      <button
                        type="button"
                        className={styles.qtyBtn}
                        onClick={() => setQuantityValue((q) => Math.max(1, (q || 0) - 1))}
                        disabled={quantityValue <= 1}
                        aria-label="Decrease quantity"
                      >
                        <LuMinus aria-hidden="true" />
                      </button>
                      <input
                        id="add-to-room-qty"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        className={styles.qtyInput}
                        value={quantityValue || ''}
                        onChange={(e) =>
                          setQuantityValue(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                        }
                      />
                      <button
                        type="button"
                        className={styles.qtyBtn}
                        onClick={() => setQuantityValue((q) => (q || 0) + 1)}
                        aria-label="Increase quantity"
                      >
                        <LuPlus aria-hidden="true" />
                      </button>
                    </div>
                  </form>
                </div>
                <div className={styles.createButtonGrop}>
                  <button
                    className={styles.createcontinueButton}
                    onClick={() => onAddItems()}
                    disabled={quantityValue < 1}
                  >
                    <LuPlus aria-hidden="true" />
                    {quantityValue > 1 ? `Add ${quantityValue} to room` : 'Add to room'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {showUploadPopup && (
        <div className={styles.uploadPopupOverlay} onClick={() => closePopup()}>
          <div className={styles.premiumUploadPopup} onClick={(e) => e.stopPropagation()}>
            <div className={styles.uploadHeader}>
              <div className={styles.headerTitleGroup}>
                <div className={styles.uploadHeaderIcon}>
                  <LuPackagePlus aria-hidden="true" />
                </div>
                <h2>Upload {selectedFurnitureCategory || 'Model'}</h2>
              </div>
              <img
                src={assets.close}
                alt="close"
                className={styles.uploadCloseBtn}
                onClick={() => closePopup()}
              />
            </div>

            <div className={styles.uploadBody}>
              <div className={styles.detailsContainer}>
                <form className={styles.uploadForm} onSubmit={handleUpload}>
                  <div className={styles.formGrid}>
                    <div className={styles.formRowFull}>
                      <label className={styles.uploadLabel}>Model File (.glb)</label>
                      <label htmlFor="glb-upload" className={styles.fileUploadBox}>
                        <input
                          type="file"
                          id="glb-upload"
                          accept=".glb"
                          required
                          onChange={handleUploadFileChange}
                          className={styles.hiddenInput}
                        />
                        <img
                          src={assets.progress_upload}
                          alt="upload"
                          style={{ width: '1.5rem', opacity: 0.8 }}
                        />
                        <div className={styles.fileBoxLabel}>
                          {uploadData.file ? uploadData.file.name : 'Click to browse GLB file'}
                        </div>
                        {!uploadData.file && (
                          <p className={styles.fileBoxHint}>Max file size: 20MB</p>
                        )}
                      </label>
                    </div>

                    <div className={styles.formRowFull}>
                      <InputField
                        label="Model Display Name*"
                        value={uploadData.name}
                        onChange={(e: any) =>
                          setUploadData({ ...uploadData, name: e.target.value })
                        }
                        placeholder="e.g. Modern Sofa"
                        borderColor="var(--primary-color-grey-2)"
                        fullWidth
                        error={null}
                        sx={{
                          '& .MuiInputBase-root': {
                            width: '100% !important',
                          },
                          '& .MuiOutlinedInput-root': {
                            width: '100% !important',
                            '&:hover .MuiOutlinedInput-notchedOutline': {
                              borderColor: 'var(--primary-color) !important',
                            },
                            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
                              borderColor: 'var(--primary-color) !important',
                            },
                          },
                          '& .MuiInputLabel-root.Mui-focused': {
                            color: 'var(--primary-color) !important',
                          },
                        }}
                      />
                    </div>

                    <div className={styles.formRowThird}>
                      <InputField
                        label="Width (mm)"
                        type="number"
                        value={uploadData.width === 0 ? '' : uploadData.width}
                        onChange={(e: any) =>
                          setUploadData({ ...uploadData, width: Number(e.target.value) })
                        }
                        placeholder="0"
                        borderColor="var(--primary-color-grey-2)"
                        fullWidth
                        error={null}
                        sx={{
                          '& .MuiInputBase-root': {
                            width: '100% !important',
                            minWidth: 'unset !important',
                          },
                          '& .MuiOutlinedInput-root': {
                            width: '100% !important',
                            '&:hover .MuiOutlinedInput-notchedOutline': {
                              borderColor: 'var(--primary-color) !important',
                            },
                            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
                              borderColor: 'var(--primary-color) !important',
                            },
                          },
                          '& .MuiInputLabel-root.Mui-focused': {
                            color: 'var(--primary-color) !important',
                          },
                        }}
                      />
                    </div>

                    <div className={styles.formRowThird}>
                      <InputField
                        label="Height (mm)"
                        type="number"
                        value={uploadData.height === 0 ? '' : uploadData.height}
                        onChange={(e: any) =>
                          setUploadData({ ...uploadData, height: Number(e.target.value) })
                        }
                        placeholder="0"
                        borderColor="var(--primary-color-grey-2)"
                        fullWidth
                        error={null}
                        sx={{
                          '& .MuiInputBase-root': {
                            width: '100% !important',
                            minWidth: 'unset !important',
                          },
                          '& .MuiOutlinedInput-root': {
                            width: '100% !important',
                            '&:hover .MuiOutlinedInput-notchedOutline': {
                              borderColor: 'var(--primary-color) !important',
                            },
                            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
                              borderColor: 'var(--primary-color) !important',
                            },
                          },
                          '& .MuiInputLabel-root.Mui-focused': {
                            color: 'var(--primary-color) !important',
                          },
                        }}
                      />
                    </div>

                    <div className={styles.formRowThird}>
                      <InputField
                        label="Depth (mm)"
                        type="number"
                        value={uploadData.depth === 0 ? '' : uploadData.depth}
                        onChange={(e: any) =>
                          setUploadData({ ...uploadData, depth: Number(e.target.value) })
                        }
                        placeholder="0"
                        borderColor="var(--primary-color-grey-2)"
                        fullWidth
                        error={null}
                        sx={{
                          '& .MuiInputBase-root': {
                            width: '100% !important',
                            minWidth: 'unset !important',
                          },
                          '& .MuiOutlinedInput-root': {
                            width: '100% !important',
                            '&:hover .MuiOutlinedInput-notchedOutline': {
                              borderColor: 'var(--primary-color) !important',
                            },
                            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
                              borderColor: 'var(--primary-color) !important',
                            },
                          },
                          '& .MuiInputLabel-root.Mui-focused': {
                            color: 'var(--primary-color) !important',
                          },
                        }}
                      />
                    </div>
                  </div>

                  <div className={styles.popupFooter}>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => closePopup()}
                      disabled={isUploading}
                    >
                      Cancel
                    </button>
                    <button type="submit" className={styles.btnPrimary} disabled={isUploading}>
                      {isUploading ? 'Uploading...' : 'Save to Library'}
                    </button>
                  </div>
                </form>
              </div>

              <div className={styles.previewContainer}>
                <label className={styles.uploadLabel}>3D View Preview</label>
                <div className={styles.modelViewerContainer}>
                  <ModelViewerComponent
                    file={uploadData.file}
                    onCanvasReady={(gl) => {
                      previewRendererRef.current = gl;
                    }}
                    onModelLoad={handleModelLoad}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}{' '}
    </>
  );
};

export default Toolbar;
