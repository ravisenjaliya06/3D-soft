import { notify } from '@/components/common/notify';
import PhinxLoader from '@/components/common/PhinxLoader';
import { API_ENDPOINT } from '@/services/ApiEndPoints';
import commonService from '@/services/CommonService';
import { REDIRECT } from '@/services/CommonStatus';
import { assets } from '@/svgPaths';
import Fullscreen from '@mui/icons-material/Fullscreen';
import FullscreenExit from '@mui/icons-material/FullscreenExit';
import Cookies from 'js-cookie';
import type React from 'react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  LuArrowLeft,
  LuChevronDown,
  LuGitBranch,
  LuGrid2X2,
  LuImage,
  LuUserRound,
} from 'react-icons/lu';
import { useDispatch, useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { UnknownAction } from 'redux';
import * as THREE from 'three';
import { Design, HeaderProps } from '../interface';
import { ObjectsSaver } from '../sceneCreator/tools/objectSaver';
import { CabinetMotionController } from '../sceneCreator/tools/openCloseTool';
import { deleteObject } from '../sceneCreator/utils';
import { RootState } from '../store';
import {
  setActiveDesignCamDepth,
  setActiveDesignCamDiameter,
  setActiveDesignCamHeight,
  setActiveDesignMinifixDiameterHole,
  setActiveDesignMinifixDistance,
  setIsLatestVersion,
} from '../store/activeDesignSlice';
import { setGlobalDoorsOpen } from '../store/dataSlice';
import { redoAction, undoAction } from '../store/historySlice';
import {
  selectHeaderCamDepth,
  selectHeaderCamDiameter,
  selectHeaderCamHeight,
  selectHeaderMinifixDiameterHole,
  selectHeaderMinifixDistance,
  selectIsLatestVersion,
} from '../store/selectors';
import { findOverlappingItems } from '../utils/overlapCheck';
import { rekeyDesignScene } from '../design/sceneSingleton';
import { CustomToast } from '../utils/CustomToast';
import { hasUnsavedChanges, markSaved, subscribeUnsaved } from '../utils/editorSession';
import { parseDesignIdsFromPathname } from '../utils/routeIds';
import styles from './header.module.css';

const Header: React.FC<HeaderProps> = ({ router, design3D }) => {
  const isUnsaved = useSyncExternalStore(subscribeUnsaved, hasUnsavedChanges, () => false);
  const dispatch = useDispatch();
  const globalDoorsOpen = useSelector((state: RootState) => state.data.globalDoorsOpen);
  const history = useSelector((state: RootState) => state.history);

  // Use selectors to get values with fallback to design settings
  const resolvedMinifixDistance = useSelector(selectHeaderMinifixDistance);
  const resolvedMinifixDiameterHole = useSelector(selectHeaderMinifixDiameterHole);
  const resolvedCamDepth = useSelector(selectHeaderCamDepth);
  const resolvedCamDiameter = useSelector(selectHeaderCamDiameter);
  const resolvedCamHeight = useSelector(selectHeaderCamHeight);
  const isLatestVersion = useSelector(selectIsLatestVersion);

  const [isLoading, setIsLoading] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isVersionDropdownOpen, setIsVersionDropdownOpen] = useState(false);
  const versionDropdownRef = useRef<HTMLDivElement | null>(null);
  const versionButtonRef = useRef<HTMLDivElement | null>(null);

  const { designId = '', versionId: versionIdFromUrl = '' } =
    typeof window !== 'undefined' && window.location?.pathname
      ? parseDesignIdsFromPathname(window.location.pathname)
      : {};

  const [designDetail, setDesignDetail] = useState<Design | null>(null);

  const fetchDesigns = async () => {
    /** Fetches all designs from the backend. */

    try {
      const response: { status: number; data: Design[] } = await commonService.get(
        API_ENDPOINT.GET_DESIGNS
      );
      if (response.status === 200) {
        const designs = response.data;
        const selectedDesign = designs.find((design) => design.id === designId);
        if (selectedDesign) {
          setDesignDetail(selectedDesign);
          // Calculate if this is the latest version
          const versions = selectedDesign.versions || [];
          const latestVersion = versions.length > 0 ? versions[0] : null;
          // Read the URL now: a save changes the version id without a page reload.
          const currentVersionId = parseDesignIdsFromPathname(window.location.pathname).versionId;
          const isLatest = !!(
            !currentVersionId ||
            (latestVersion && latestVersion.id === currentVersionId)
          );
          dispatch(setIsLatestVersion(isLatest));
        }
      }
    } catch (e) {
      console.error('Error fetching designs:', e);
    }
  };

  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const handleRenameVersion = async () => {
    if (!renaming) return;
    const { id, name } = renaming;
    setRenaming(null);
    try {
      const response = await commonService.put(API_ENDPOINT.RENAME_DESIGN_VERSION(id), { name });
      if (response?.status !== 200) throw new Error('rename failed');
      await fetchDesigns();
    } catch {
      notify('Could not rename the version. Try again.');
    }
  };

  /** The name the user gave a version, if any (new versions carry the design's name). */
  const getCustomName = (name?: string) =>
    name && name !== designDetail?.design_name ? name : '';

  const getVersionName = (vId: string) => {
    if (!designDetail?.versions) return 'Version';
    const totalVersions = designDetail.versions.length;
    // Versions are newest first
    const index = designDetail.versions.findIndex((v) => v.id === vId);
    if (index === -1) return 'Version';
    return `v${totalVersions - index}`;
  };

  const handleVersionSelect = (vId: string) => {
    setIsVersionDropdownOpen(false);
    setIsLoading(true);
    window.location.href = `/design/${designId}/${vId}`;
  };

  const handleMakeLatest = async (vId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setIsVersionDropdownOpen(false);
    setIsLoading(true);

    try {
      // 1. Fetch catalogs for the specific version
      const response: { status: number; data: { catalogs: any } } = await commonService.get(
        API_ENDPOINT.GET_DESIGN_CATALOG_ITEMS(designId, vId)
      );

      if (response.status === 200) {
        // 2. Extract and flatten catalogs
        const catalogsObj = response.data.catalogs;
        const flattenedCatalogs: any[] = [];
        Object.values(catalogsObj).forEach((catList: any) => {
          if (Array.isArray(catList)) {
            flattenedCatalogs.push(...catList);
          }
        });

        if (flattenedCatalogs.length === 0) {
          toast(({ closeToast }) => (
            <CustomToast
              appearance="error"
              message="No catalogs found to duplicate."
              closeToast={closeToast}
            />
          ));
          setIsLoading(false);
          return;
        }

        // 3. Save as new version
        const payload = {
          design_id: designId,
          items: flattenedCatalogs,
        };

        const createResponse = await commonService.post(
          API_ENDPOINT.CREATE_LIBRARY_CATALOGS(false, true),
          payload
        );

        if (createResponse.status === 201) {
          const newVersionId = createResponse.data?.version_id;
          toast(({ closeToast }) => (
            <CustomToast
              appearance="success"
              message="New version created successfully!"
              closeToast={closeToast}
            />
          ));
          if (newVersionId) {
            window.location.href = `/design/${designId}/${newVersionId}`;
          } else {
            router.reload();
          }
        } else {
          toast(({ closeToast }) => (
            <CustomToast
              appearance="error"
              message="Failed to create new version."
              closeToast={closeToast}
            />
          ));
        }
      }
    } catch (err) {
      console.error('Error in handleMakeLatest:', err);
      toast(({ closeToast }) => (
        <CustomToast
          appearance="error"
          message="An error occurred while duplicating version."
          closeToast={closeToast}
        />
      ));
    } finally {
      setIsLoading(false);
    }
  };

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isRenderDropdownOpen, setIsRenderDropdownOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const dropdownButtonRef = useRef<HTMLButtonElement | null>(null);
  const renderDropdownRef = useRef<HTMLDivElement | null>(null);
  const renderDropdownButtonRef = useRef<HTMLDivElement | null>(null);
  const [showSettingsPopup, setShowSettingsPopup] = useState(false);
  const [minifixDistance, setMinifixDistance] = useState(resolvedMinifixDistance);
  const [minifixDiameterHole, setMinifixDiameterHole] = useState(resolvedMinifixDiameterHole);
  const [camDepth, setCamDepth] = useState(resolvedCamDepth);
  const [camDiameter, setCamDiameter] = useState(resolvedCamDiameter);
  const [camHeight, setCamHeight] = useState(resolvedCamHeight);

  const handleClear = () => {
    /** Opens the confirmation popup to clear the current design. */

    if (!designId) {
      return;
    }
    setShowClearConfirm(true);
  };

  const confirmClear = async () => {
    /** Confirms and clears all design data from the backend and 3D scene. */

    setShowClearConfirm(false);
    setIsLoading(true);

    deleteObject(true);
    setIsLoading(false);
  };

  // Initialize values from Redux when popup opens
  useEffect(() => {
    if (showSettingsPopup) {
      setMinifixDistance(resolvedMinifixDistance);
      setMinifixDiameterHole(resolvedMinifixDiameterHole);
      setCamDepth(resolvedCamDepth);
      setCamDiameter(resolvedCamDiameter);
      setCamHeight(resolvedCamHeight);
    }
  }, [
    showSettingsPopup,
    resolvedMinifixDistance,
    resolvedMinifixDiameterHole,
    resolvedCamDepth,
    resolvedCamDiameter,
    resolvedCamHeight,
  ]);

  const handleZoomModeToggle = () => {
    /** Toggles zoom mode in the 3D design viewer. */

    if (design3D) {
      design3D.toggleZoomMode?.(!design3D.isZoomMode);
    }
  };

  const handleClick = (route: string) => {
    /** Handles navigation to a specific route. Fullscreen state is preserved. */
    /** Handles navigation to a specific route. Fullscreen state is preserved. */

    setIsLoading(true);
    router.push(route).then(() => setIsLoading(false));
    router.push(route).then(() => setIsLoading(false));
  };

  useEffect(() => {
    fetchDesigns();
  }, []);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        dropdownButtonRef.current &&
        !dropdownButtonRef.current.contains(event.target as Node)
      ) {
        setIsDropdownOpen(false);
      }

      if (
        renderDropdownRef.current &&
        !renderDropdownRef.current.contains(event.target as Node) &&
        renderDropdownButtonRef.current &&
        !renderDropdownButtonRef.current.contains(event.target as Node)
      ) {
        setIsRenderDropdownOpen(false);
      }

      if (
        versionDropdownRef.current &&
        !versionDropdownRef.current.contains(event.target as Node) &&
        versionButtonRef.current &&
        !versionButtonRef.current.contains(event.target as Node)
      ) {
        setIsVersionDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = () => {
    /** Toggles fullscreen mode for the browser view. */

    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => {
        // Attempt to lock the Escape key so it can be used for app logic (like stopping wall drawing)
        // instead of exiting fullscreen. The user can still exit by holding Escape or clicking the button.
        if (
          typeof navigator !== 'undefined' &&
          (navigator as any).keyboard &&
          (navigator as any).keyboard.lock
        ) {
          (navigator as any).keyboard
            .lock(['Escape'])
            .catch((e: any) => console.debug('Keyboard lock not supported', e));
        }
      });
    } else {
      if (document.exitFullscreen) {
        if (
          typeof navigator !== 'undefined' &&
          (navigator as any).keyboard &&
          (navigator as any).keyboard.unlock
        ) {
          (navigator as any).keyboard.unlock();
        }
        document.exitFullscreen();
      }
    }
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Ctrl+Shift+D = screenshot (plain Ctrl+D copies the selected item).
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        handleScreenshot();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [design3D]);

  const handleProfileClick = () => {
    /** Toggles the visibility of the user profile dropdown menu. */

    setIsDropdownOpen((prev) => !prev);
  };

  const profileSetting = () => {
    /** Redirects the user to profile settings. */

    router.push(REDIRECT.SETTINGS);
  };

  const handleLogout = () => {
    /** Logs out the user, clears tokens, and redirects to the unauthorized screen. */

    localStorage.removeItem('token');
    Cookies.remove('token', { path: '' });
    router.push({
      pathname: REDIRECT.UNAUTHORIZED,
    });
  };

  const handleNesting = async () => {
    /** Fetches nesting data for the current design and navigates to the MES screen. */

    setIsLoading(true);

    try {
      const response: any = await commonService.post(
        API_ENDPOINT.CREATE_DESIGN_NESTING(designId),
        {}
      );
      if (response.status === 200) {
        router.push(`/design/${designId}/${versionIdFromUrl}/nesting`);
      } else {
        toast(({ closeToast }) => (
          <CustomToast
            appearance="error"
            message={
              response?.data?.message ||
              response?.data?.error + '. Please create a design first before generate nesting.' ||
              'Error occurred while generating nesting data.'
            }
            closeToast={closeToast}
          />
        ));
      }
    } catch (e: any) {
      console.error('Error fetching designs:', e);
      toast(({ closeToast }) => (
        <CustomToast
          appearance="error"
          message={e?.response?.data?.message || e?.message || 'An error occurred.'}
          closeToast={closeToast}
        />
      ));
    } finally {
      setIsLoading(false);
    }
  };

  const handleRender = async () => {
    if (!design3D || !design3D.renderer || !designId) return;

    setIsLoading(true);
    try {
      await commonService.put(API_ENDPOINT.UPDATE_DESIGN_DETAILS(designId), {
        rendering_project_id: null,
      });
      await commonService.post(API_ENDPOINT.CLEAR_RENDER_IMAGES(designId), {});

      // Ensure world matrices are updated before computing bounds
      design3D.scene.updateMatrixWorld(true);

      const box = new THREE.Box3();
      design3D.scene.traverseVisible((child: any) => {
        if (child.isMesh && child.geometry) {
          // Ignore known helper/background names
          const name = (child.name || '').toLowerCase();
          if (name.includes('grid') || name.includes('helper')) {
            return;
          }

          if (!child.geometry.boundingBox) {
            child.geometry.computeBoundingBox();
          }
          if (child.geometry.boundingBox) {
            const childBox = new THREE.Box3().copy(child.geometry.boundingBox);
            childBox.applyMatrix4(child.matrixWorld);

            const childSize = new THREE.Vector3();
            childBox.getSize(childSize);
            if (childSize.x < 100000 && childSize.y < 100000 && childSize.z < 100000) {
              box.union(childBox);
            }
          }
        }
      });

      if (box.isEmpty()) {
        notify('Scene is empty');
        setIsLoading(false);
        return;
      }

      const center = new THREE.Vector3();
      box.getCenter(center);
      const size = new THREE.Vector3();
      box.getSize(size);

      const maxDim = Math.max(size.x, size.y, size.z);
      const isPersp = (design3D.camera as any).isPerspectiveCamera;
      const fov = isPersp
        ? (design3D.camera as THREE.PerspectiveCamera).fov * (Math.PI / 180)
        : Math.PI / 4;

      // Calculate appropriate distance to fit maxDim with a slight margin
      let cameraZ = Math.abs(maxDim / 2 / Math.tan(fov / 2));
      cameraZ *= 0.95;

      const originalPosition = design3D.camera.position.clone();
      const originalTarget = design3D.controls.target.clone();

      design3D.controls.target.copy(center);

      const angles = [
        { name: 'front', pos: new THREE.Vector3(center.x, center.y, center.z + cameraZ) },

        // NOTE: Currently, comment this. because render API allow only three image.
        // { name: 'back', pos: new THREE.Vector3(center.x, center.y, center.z - cameraZ) },
        // { name: 'left', pos: new THREE.Vector3(center.x - cameraZ, center.y, center.z) },
        // { name: 'right', pos: new THREE.Vector3(center.x + cameraZ, center.y, center.z) },
        { name: 'top', pos: new THREE.Vector3(center.x, center.y + cameraZ, center.z) },
        {
          name: 'isometric',
          pos: new THREE.Vector3(
            center.x + cameraZ * 0.7,
            center.y + cameraZ * 0.7,
            center.z + cameraZ * 0.7
          ),
        },
      ];

      const raycaster = new THREE.Raycaster();
      let capturedAnglesCount = 0;

      for (let i = 0; i < angles.length; i++) {
        const angle = angles[i];
        design3D.camera.position.copy(angle.pos);
        design3D.camera.lookAt(center);
        design3D.controls.update();

        // Check for wall interference
        raycaster.setFromCamera(new THREE.Vector2(0, 0), design3D.camera);
        const intersects = raycaster.intersectObjects(design3D.scene.children, true);

        let isBlockedByWall = false;
        if (intersects.length > 0) {
          const firstHit = intersects[0].object;
          if (firstHit.userData?.type === 'wall' || firstHit.name.toLowerCase().includes('wall')) {
            isBlockedByWall = true;
          }
        }

        if (isBlockedByWall) {
          continue;
        }

        design3D.renderer.render(design3D.scene, design3D.camera);

        const dataURL = design3D.renderer.domElement.toDataURL('image/png');
        const res = await fetch(dataURL);
        const blob = await res.blob();

        const formData = new FormData();
        formData.append('image', blob, `${angle.name}.png`);

        await commonService.post(API_ENDPOINT.UPLOAD_RENDER_IMAGE(designId), formData);
        capturedAnglesCount++;
      }

      design3D.camera.position.copy(originalPosition);
      design3D.controls.target.copy(originalTarget);
      design3D.controls.update();

      if (capturedAnglesCount === 0) {
        notify(
          'Could not capture any angles clearly (all blocked by walls). Please adjust walls or scene.'
        );
      } else {
        router.push(`/rendering/?designId=${designId}`);
      }
    } catch (error) {
      console.error('Error during rendering', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoToRender = () => {
    router.push(`/rendering/?designId=${designId}`);
  };

  const handleScreenshot = () => {
    /** Captures a screenshot of the 3D scene and downloads it as a PNG file. */

    if (!design3D || !design3D.renderer) {
      console.error('Renderer not available');
      return;
    }

    design3D.renderer.render(design3D.scene, design3D.camera);
    const dataURL = design3D.renderer.domElement.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = dataURL;
    link.download = `screenshot-${new Date().toISOString()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenCloseClick = () => {
    if (!design3D || !design3D.scene) return;

    /** Toggles open/close animations for doors and drawers in the 3D scene. */
    const controller = new CabinetMotionController();

    const newState = !globalDoorsOpen;
    dispatch(setGlobalDoorsOpen(newState));

    controller.toggleAll(design3D.scene, newState);
  };

  const handleSettingsClick = () => {
    setShowSettingsPopup(true);
  };

  const handleSaveHeaderSettings = () => {
    // Dispatch design-level overrides to Redux
    dispatch(setActiveDesignMinifixDistance(minifixDistance));
    dispatch(setActiveDesignMinifixDiameterHole(minifixDiameterHole));
    dispatch(setActiveDesignCamDepth(camDepth));
    dispatch(setActiveDesignCamDiameter(camDiameter));
    dispatch(setActiveDesignCamHeight(camHeight));

    // Note: We don't update existing cupboards - they keep their own settings
    // Only new cupboards will use these updated design-level settings

    setSuccessMessage('Design settings updated successfully!');
    setTimeout(() => {
      setSuccessMessage(null);
      setShowSettingsPopup(false);
    }, 2000);
  };

  const isSavingRef = useRef(false);

  const handleSave = async (asNewVersion = false) => {
    /**
     * Saves the scene into the current version, or as a new one, and stays on the page
     * (no reload, undo list kept).
     */

    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setIsLoading(true);
    try {
      // Read the URL now: a save changes the version id without a page reload.
      const urlVersionId = parseDesignIdsFromPathname(window.location.pathname).versionId;
      const currentVersionId = urlVersionId || designDetail?.versions?.[0]?.id;
      const overwrite = !asNewVersion && !!currentVersionId;

      const objectSaver = new ObjectsSaver();
      const savedVersionId = await objectSaver.saveAllObjects(
        overwrite ? currentVersionId : undefined
      );
      if (!savedVersionId) return;

      const versionCount = designDetail?.versions?.length || 0;
      const versionLabel = overwrite ? 'v' + (versionCount || 1) : 'v' + (versionCount + 1);

      if (!overwrite) {
        const newUrl = `/design/${designId}/${savedVersionId}`;
        // Same scene, new version id: point the scene cache and the address bar at it.
        rekeyDesignScene(designId, urlVersionId || '', savedVersionId);
        window.history.replaceState(
          { ...(window.history.state || {}), as: newUrl, url: newUrl },
          '',
          newUrl
        );
      }
      markSaved(urlVersionId);

      toast(
        ({ closeToast }) => (
          <CustomToast
            appearance="success"
            message={
              overwrite ? `${versionLabel} saved.` : `Design saved as ${versionLabel}.`
            }
            closeToast={closeToast}
          />
        ),
        {
          position: 'top-center',
          className:
            '!overflow-hidden !rounded-[0.75rem] !border !border-[var(--primary-color)] !bg-white !p-0',
          style: { padding: 0, minHeight: 'auto' },
        }
      );

      await fetchDesigns();

      // Saved, but warn when cabinets sit inside each other (would cut wrong parts).
      if (design3D?.scene) {
        const overlaps = findOverlappingItems(design3D.scene);
        if (overlaps.length) {
          const [a, b] = overlaps[0];
          const more = overlaps.length > 1 ? ` (+${overlaps.length - 1} more)` : '';
          notify(`Check the layout: "${a}" overlaps "${b}"${more}.`);
        }
      }
    } catch (err) {
      console.error('Error saving design:', err);
      notify('Could not save the design. Check your connection and try again.');
    } finally {
      isSavingRef.current = false;
      setIsLoading(false);
    }
  };

  // Ctrl/⌘ + S saves (the latest version only). A ref keeps the listener on the newest handler.
  const saveShortcutRef = useRef<() => void>(() => {});
  saveShortcutRef.current = () => {
    if (isLatestVersion) handleSave();
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveShortcutRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const headerTools = [
    {
      option: 'undo',
      name: 'Undo',
      icon: assets.newundo,
      disabled: !isLatestVersion || !history?.past?.length || history?.isApplying,
      onClick: () => dispatch(undoAction() as unknown as UnknownAction),
    },
    {
      option: 'redo',
      name: 'Redo',
      icon: assets.newredu,
      disabled: !isLatestVersion || !history?.future?.length || history?.isApplying,
      onClick: () => dispatch(redoAction() as unknown as UnknownAction),
    },
    {
      option: 'clear',
      name: 'Clear',
      icon: assets.newclear,
      disabled: !isLatestVersion,
      onClick: handleClear,
    },
    {
      option: 'zoom',
      name: 'Zoom',
      icon: assets.newzoom,
      disabled: false,
      onClick: handleZoomModeToggle,
    },
    {
      option: 'save',
      name: 'Save Design',
      icon: assets.save,
      disabled: !isLatestVersion,
      onClick: () => handleSave(),
    },
    {
      option: 'screenshot',
      name: 'Screenshot',
      icon: assets.screenshot_svg,
      disabled: false,
      onClick: handleScreenshot,
    },
    {
      option: 'Open/Close',
      name: 'Open/Close',
      icon: assets.newopenclose,
      disabled: false,
      onClick: handleOpenCloseClick,
    },
    {
      option: 'settings',
      name: 'Settings',
      icon: assets.setting_svg,
      disabled: !isLatestVersion,
      onClick: handleSettingsClick,
    },
  ];

  return (
    <>
      {isLoading && <PhinxLoader overlay label="Crafting your space…" />}
      <div className={styles.header}>
        {/* Left: back to designs, design name, version */}
        <div className={styles.headerStart}>
          <button
            type="button"
            className={styles.backButton}
            onClick={() => handleClick(REDIRECT.DESIGNS)}
            title="Back to designs"
            aria-label="Back to designs"
          >
            <LuArrowLeft aria-hidden="true" />
          </button>
          <span className={styles.headerDivider} aria-hidden="true" />
          <div className={styles.headerTitle}>
            <span className={styles.headerEyebrow}>
              Workshop
              {isUnsaved && (
                <span className={styles.unsavedTag} title="Press Ctrl+S to save">
                  Unsaved
                </span>
              )}
            </span>
            <p title={designDetail ? designDetail.design_name : 'Furniture Design'}>
              {designDetail ? designDetail.design_name : 'Furniture Design'}
            </p>
          </div>

          {designDetail && designDetail.versions && designDetail.versions.length > 0 && (
            <div className={styles.versionWrapper}>
              <div
                className={styles.versionSelector}
                onClick={() => setIsVersionDropdownOpen(!isVersionDropdownOpen)}
                ref={versionButtonRef}
              >
                <LuGitBranch aria-hidden="true" />
                <p>
                  {versionIdFromUrl
                    ? getVersionName(versionIdFromUrl)
                    : 'v' + (designDetail?.versions?.length || '')}
                </p>
                <LuChevronDown
                  aria-hidden="true"
                  className={`${styles.versionChevron} ${isVersionDropdownOpen ? styles.versionChevronOpen : ''}`}
                />
              </div>

              {isVersionDropdownOpen && (
                <div className={styles.versionDropdown} ref={versionDropdownRef}>
                  <p className={styles.versionDropdownTitle}>Saved versions</p>
                  {isLatestVersion && (
                    <button
                      type="button"
                      className={styles.saveNewButton}
                      onClick={() => {
                        setIsVersionDropdownOpen(false);
                        handleSave(true);
                      }}
                    >
                      Save as new version
                    </button>
                  )}
                  {designDetail.versions.map((v, index) => (
                    <div
                      key={v.id}
                      className={`${styles.versionItem} ${
                        v.id === versionIdFromUrl || (!versionIdFromUrl && index === 0)
                          ? styles.active
                          : ''
                      }`}
                      onClick={() => handleVersionSelect(v.id)}
                    >
                      <div className={styles.versionInfo}>
                        <span>{getVersionName(v.id)}</span>
                        {renaming?.id === v.id ? (
                          <input
                            autoFocus
                            className={styles.versionInput}
                            value={renaming.name}
                            maxLength={100}
                            placeholder="Version name, then Enter"
                            aria-label="Version name"
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenaming({ id: v.id, name: e.target.value })}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') handleRenameVersion();
                              if (e.key === 'Escape') setRenaming(null);
                            }}
                          />
                        ) : (
                          <span className={styles.versionId}>{getCustomName(v.name) || v.id}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className={styles.makeLatestButton}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenaming({ id: v.id, name: getCustomName(v.name) });
                        }}
                        title="Rename this version"
                      >
                        Rename
                      </button>
                      <button
                        className={styles.makeLatestButton}
                        onClick={(e) => handleMakeLatest(v.id, e)}
                        title="Make this version the latest"
                      >
                        Make Latest
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Centre: editing tools in one capsule */}
        <div className={styles.headerTools}>
          {headerTools.map(({ option, name, icon, disabled, onClick }) => (
            <div key={option} className={styles.headerToolList}>
              <div
                key={option}
                className={disabled ? styles.disabledHeaderIcon : styles.headerIcon}
                onClick={disabled ? undefined : onClick}
                title={name}
              >
                <img src={icon || '/placeholder.svg'} alt={name} />
                <span>{name}</span>
              </div>
            </div>
          ))}
        </div>

        {!isLatestVersion && (
          <div className={styles.viewOnlyMessage}>
            This is in view mode only. If you want to make changes, switch to the latest version or
            update this version to latest first, then make your changes.
          </div>
        )}

        {/* Right: window controls, then production actions */}
        <div className={styles.header_rightmenu}>
          <button
            type="button"
            className={styles.frameIcon}
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit full screen' : 'Full screen'}
            aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
          >
            {isFullscreen ? <FullscreenExit /> : <Fullscreen />}
          </button>
          <div className={styles.menuAnchor}>
            <button
              type="button"
              className={`${styles.frameIcon} ${isDropdownOpen ? styles.frameIconActive : ''}`}
              onClick={handleProfileClick}
              ref={dropdownButtonRef}
              title="Account"
              aria-label="Account"
            >
              <LuUserRound aria-hidden="true" />
            </button>
            {isDropdownOpen && (
              <div className={styles.dropdownMenuProfile} ref={dropdownRef}>
                <ul className={styles.ProfiledropdownList}>
                  <li onClick={profileSetting}>Profile Settings</li>
                  <img
                    src={assets.edit_delete_line || '/placeholder.svg'}
                    alt="edit-delete-line"
                    className={styles.edit_delete_line}
                  />
                  <li onClick={handleLogout}>Logout</li>
                </ul>
              </div>
            )}
          </div>

          <span className={styles.headerDivider} aria-hidden="true" />

          <div
            className={`${styles.nestingbutton} ${styles.nestingGhost} ${!isLatestVersion ? styles.disabled : ''}`}
            onClick={isLatestVersion ? handleNesting : undefined}
          >
            <LuGrid2X2 aria-hidden="true" />
            <p>Nesting</p>
          </div>

          <div className={styles.menuAnchor}>
            {designDetail && (designDetail as any).rendering_project_id ? (
              <div
                className={`${styles.nestingbutton} ${styles.renderButton} ${styles.renderSplit} ${!isLatestVersion ? styles.disabled : ''}`}
              >
                <p
                  onClick={isLatestVersion ? handleGoToRender : undefined}
                  className={styles.renderSplitMain}
                  style={{ cursor: isLatestVersion ? 'pointer' : 'not-allowed' }}
                >
                  <LuImage aria-hidden="true" />
                  View Render
                </p>
                <div
                  ref={renderDropdownButtonRef}
                  onClick={
                    isLatestVersion ? () => setIsRenderDropdownOpen((prev) => !prev) : undefined
                  }
                  className={styles.renderSplitToggle}
                  style={{ cursor: isLatestVersion ? 'pointer' : 'not-allowed' }}
                  title={isLatestVersion ? 'Render options' : 'View only mode'}
                >
                  <LuChevronDown aria-hidden="true" />
                </div>
              </div>
            ) : (
              <div
                className={`${styles.nestingbutton} ${styles.renderButton} ${!isLatestVersion ? styles.disabled : ''}`}
                onClick={isLatestVersion ? handleRender : undefined}
              >
                <LuImage aria-hidden="true" />
                <p>Render</p>
              </div>
            )}
            {isRenderDropdownOpen && (
              <div className={styles.dropdownMenuRender} ref={renderDropdownRef}>
                <ul className={styles.ProfiledropdownList}>
                  <li
                    onClick={() => {
                      setIsRenderDropdownOpen(false);
                      handleGoToRender();
                    }}
                  >
                    View Render
                  </li>
                  <img
                    src={assets.edit_delete_line || '/placeholder.svg'}
                    alt="edit-delete-line"
                    className={styles.edit_delete_line}
                  />
                  <li
                    onClick={() => {
                      setIsRenderDropdownOpen(false);
                      handleRender();
                    }}
                  >
                    Generate New Render
                  </li>
                </ul>
              </div>
            )}
          </div>

          {isLoading && <PhinxLoader overlay label="Crafting your space…" />}
        </div>
      </div>

      {showClearConfirm && (
        <div className={styles.confirmPopup}>
          <div className={styles.confirmContent}>
            <p>
              Are you sure you want to clear all catalogs and reset the scene? This cannot be
              undone.
            </p>
            <div className={styles.buttonGroup}>
              <button className={styles.confirmButton} onClick={confirmClear}>
                Yes, Clear
              </button>
              <button className={styles.cancelButton} onClick={() => setShowClearConfirm(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {showSettingsPopup && (
        <div className={styles.popupOverlay}>
          <div className={styles.minifixPopupContent}>
            {/* Header with icon and title */}
            <div className={styles.popupHeader}>
              <div className={styles.settingsTitleContainer}>
                <img src={assets.Setting || '/placeholder.svg'} alt="Settings Icon" />
                <div>
                  <h2>Design Settings</h2>
                </div>
              </div>
              <img
                src={assets.close || '/placeholder.svg'}
                alt="Close"
                className={styles.minifixCancelButton}
                onClick={() => setShowSettingsPopup(false)}
              />
            </div>

            <div className={styles.minifixFormGroupWrapper}>
              {/* Minifix Settings Section */}
              <h4 className={styles.sectionSubtitle}>Minifix Settings</h4>
              <div className={styles.minifixFlexRow}>
                <div className={styles.minifixInputGroup}>
                  <label htmlFor="minifix-spacing">Distance (mm)</label>
                  <input
                    id="minifix-Dsitance"
                    type="number"
                    value={minifixDistance}
                    onChange={(e) => setMinifixDistance(Number(e.target.value))}
                    min="1"
                  />
                </div>
                <div className={styles.minifixInputGroup}>
                  <label htmlFor="minifix-diameter-hole">Minifix Diameter Hole (mm)</label>
                  <input
                    id="minifix-diameter-hole"
                    type="number"
                    value={minifixDiameterHole}
                    onChange={(e) => setMinifixDiameterHole(Number(e.target.value))}
                    min="1"
                  />
                </div>
                <div className={styles.minifixInputGroup}>
                  <label htmlFor="cam-depth">Cam Depth (mm)</label>
                  <input
                    id="cam-depth"
                    type="number"
                    value={camDepth}
                    onChange={(e) => setCamDepth(Number(e.target.value))}
                    min="1"
                  />
                </div>
              </div>

              {/* Camlock Settings Section */}
              <h4 className={styles.sectionSubtitle}>Camlock Settings</h4>
              <div className={styles.minifixFlexRow}>
                <div className={styles.minifixInputGroup}>
                  <label htmlFor="cam-diameter">Cam Diameter (mm)</label>
                  <input
                    id="cam-diameter"
                    type="number"
                    value={camDiameter}
                    onChange={(e) => setCamDiameter(Number(e.target.value))}
                    min="1"
                  />
                </div>
                <div className={styles.minifixInputGroup}>
                  <label htmlFor="cam-height">Cam Height (mm)</label>
                  <input
                    id="cam-height"
                    type="number"
                    value={camHeight}
                    onChange={(e) => setCamHeight(Number(e.target.value))}
                    min="1"
                  />
                </div>
              </div>

              {/* Submit Button */}
              <div className={styles.minifixSubmitGroup}>
                <button className={styles.minifixSubmitButton} onClick={handleSaveHeaderSettings}>
                  Save Changes
                </button>
                {successMessage && (
                  <div className={styles.successPopup}>
                    <img src={assets.success} alt="Success" />
                    <p>{successMessage}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Header;
