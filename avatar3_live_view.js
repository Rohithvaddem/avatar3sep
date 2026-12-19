/**
 * Aspirealty Avatar 3 - Standalone 3D Interactive Model
 * Features:
 *  - Full 3D Map Viewport (Satellite Terrain + Blueprint Layout Plane + Streetlights)
 *  - Plot Buttons with accurate schematic coordinates, status colors, and click details modal
 *  - Single Car roaming across the whole layout strictly on black road corridors
 *  - Lighting Modes (Day, Sunset, Night), Status Filters, and Search Jump
 */

(function () {
    'use strict';

    // ---------------- Module State ----------------
    let scene, camera, renderer, controls;
    let groundMesh, layoutTexture, layoutWorldGroup, satelliteMesh;
    const plotButtons = {};      // plotNo -> THREE.Sprite
    const plotMeshes = {};       // plotNo -> THREE.Mesh
    const customPlotStyles = {};
    let downloadedHouseTemplate = null;
    let downloadedHouseFullTemplate = null;
    let downloadedHouseFarTemplate = null;
    let fullHouseRequested = false;
    const houseLods = new Map();
    let downloadedHouseSize = null;
    const isLowPowerDevice = (typeof navigator !== 'undefined' && (
        /Mobi|Android|iPhone|iPad|iPod|Tablet/i.test(navigator.userAgent || '') ||
        (navigator.maxTouchPoints > 1 && window.innerWidth <= 1180)
    )) || window.innerWidth <= 900;
    const downloadedHousePlacements = new Map();
    let houseInstancedGroup = null;
    let houseMedBatches = [];
    let houseFarBatches = [];
    let lastHouseLodUpdate = -Infinity;
    const lastHouseLodCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
    const _labelWorld = new THREE.Vector3();
    const _labelView = new THREE.Vector3();
    const _tmpPlacementMat = new THREE.Matrix4();
    const _tmpBatchMat = new THREE.Matrix4();
    const _tmpQuat = new THREE.Quaternion();
    const _tmpPos = new THREE.Vector3();
    const _tmpScale = new THREE.Vector3();
    const _yAxis = new THREE.Vector3(0, 1, 0);
    let streetLightGroup = null;
    let streetLightBatches = [];
    let streetLightPlacements = [];
    let streetLightEmissiveMaterials = [];
    let lastStreetLightUpdate = -Infinity;
    try {
        const styles = JSON.parse(localStorage.getItem('avatar3_house_styles_v1'));
        if (styles && typeof styles === 'object') {
            for (const [plot, style] of Object.entries(styles)) {
                if (/^\d+$/.test(plot) && ['downloaded','villa','duplex','bungalow','open'].includes(style)) customPlotStyles[plot] = style;
            }
        }
    } catch (_) {}
    let globalDefaultStyle = 'villa';
    const plotGroups = {};       // plotNo -> THREE.Group
    let lights = {};
    let currentLightingMode = 'day';
    let skyDomeMesh = null;
    const skyDomeTextures = {};
    let pmremGenerator = null;
    const skyEnvTextures = {};
    let _cachedArchTextures = null;
    let parkFountainSpray = null;
    let parkFountainRipple = null;
    let villaApronsGroup = null;
    let isAutoRotating = false;
    let hoveredButton = null;
    let selectedPlotNo = null;
    let animFrameId = null;
    let isActive = false;
    let uiReady = false;
    let activeFilterStatus = 'ALL';
    let isLayoutOnly = false;

    // Highlight Beacon
    let beaconRing = null;
    let beaconLight = null;

    // Single Roaming Car + Walk Simulator State
    let singleCarMesh = null;
    let singleCarState = null;
    let headlightMat = null;
    let taillightMat = null;
    let fortunerTemplatePromise = null;
    let simMode = 'orbit';           // 'orbit' | 'walk'
    const simKeys = {};
    const simPlayerPos = new THREE.Vector3();
    let simYaw = 0;
    let simPitch = -0.05;
    let savedOrbitState = null;
    let lastFrameTime = performance.now();

    // Camera animation state
    let isCameraAnimating = false;
    let cameraStartPos = null;
    let cameraEndPos = null;
    let targetStartPos = null;
    let targetEndPos = null;
    let cameraAnimProgress = 1;
    const CAMERA_ANIM_SPEED = 0.045;

    // Dimensions & Calibration
    const LAYOUT_WIDTH = 250;
    const LAYOUT_HEIGHT = 140.6;

    const CAMERA_PRESETS = {
        isometric: { pos: [0, 180, 100], target: [0, 0, 0] },
        topDown: { pos: [0, 190, 0.01], target: [0, 0, 0] }
    };

    function layoutBounds() {
        layoutWorldGroup.updateMatrixWorld(true);
        const box=new THREE.Box3();
        Object.values(plotGroups).forEach(group=>box.expandByPoint(group.getWorldPosition(new THREE.Vector3())));
        if (plotGroups[1]) box.expandByPoint(parkEntranceEdge());
        if (plotGroups[206]) box.expandByPoint(parkFourEdge());
        box.expandByScalar(8*Math.max(calibration.scale,1)); return box;
    }
    function parkEntranceEdge() {
        const offset=new THREE.Vector3(28*calibration.scale*calibration.width,0,8*calibration.scale*calibration.depth);
        offset.applyAxisAngle(new THREE.Vector3(0,1,0),THREE.MathUtils.degToRad(calibration.rotation));
        return plotGroups[1].getWorldPosition(new THREE.Vector3()).add(offset);
    }
    function parkFourEdge() {
        const offset=new THREE.Vector3(-16*calibration.scale*calibration.width,0,-10*calibration.scale*calibration.depth);
        offset.applyAxisAngle(new THREE.Vector3(0,1,0),THREE.MathUtils.degToRad(calibration.rotation));
        return plotGroups[206].getWorldPosition(new THREE.Vector3()).add(offset);
    }
    function layoutFocusCenter() {
        if (renderer && renderer.domElement.clientWidth <= 600) {
            const points=Object.entries(plotGroups).filter(([no])=>Number(no)>6).map(([,group])=>group.getWorldPosition(new THREE.Vector3()));
            if(points.length) return new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
        }
        return layoutBounds().getCenter(new THREE.Vector3());
    }
    function fittedCameraPosition(preset) {
        const viewport=document.getElementById('threeCanvasContainer');
        camera.aspect=viewport.clientWidth/Math.max(viewport.clientHeight,1); camera.updateProjectionMatrix();
        const target=layoutFocusCenter();
        const points=Object.values(plotGroups).flatMap(group=>{
            const p=group.getWorldPosition(new THREE.Vector3());
            // Include the plan's park/entrance edges beyond the last plot centres.
            return [[-6,-6],[-6,6],[6,-6],[6,6]].map(([x,z])=>p.clone().add(new THREE.Vector3(x*calibration.scale,0,z*calibration.scale)));
        });
        points.push(parkEntranceEdge());
        points.push(parkFourEdge());
        const direction = new THREE.Vector3(...preset).normalize();
        const shell=document.body.classList.contains('layout-shell');
        const compact=window.innerWidth<=992;
        const chromeLeft=document.getElementById('floatingLegendCard')?.classList.contains('collapsed')?186:(document.getElementById('floatingLegendCard')?.getBoundingClientRect().width||224)+36;
        const chromeTop=112;
        const chromeBottom=compact?276:72;
        const limitX=shell?Math.max(.2,(viewport.clientWidth-(compact?24:chromeLeft+72))/viewport.clientWidth)*.97:.9;
        const limitY=shell?Math.max(.2,(viewport.clientHeight-(chromeTop+chromeBottom))/viewport.clientHeight)*.97:.88;
        let distance=60;
        const probe=camera.clone();
        for(let i=0;i<80;i++) {
            probe.position.copy(target).addScaledVector(direction,distance); probe.lookAt(target); probe.updateMatrixWorld();
            const fits=points.every(point=>{
                const p=point.clone().project(probe);return Math.abs(p.x)<limitX&&Math.abs(p.y)<limitY;
            });
            if(fits) break; distance*=1.07;
        }
        // Tall screens need a farther fit than the original orbit limit allowed.
        if (controls) controls.maxDistance=Math.max(1000,distance*1.2);
        // Centre the projected footprint, since perspective shifts its visual centre.
        for (let i=0;i<3;i++) {
            probe.position.copy(target).addScaledVector(direction,distance);
            probe.lookAt(target); probe.updateMatrixWorld();
            const projected=points.map(point=>point.clone().project(probe));
            const cx=(Math.min(...projected.map(p=>p.x))+Math.max(...projected.map(p=>p.x)))/2;
            const cy=(Math.min(...projected.map(p=>p.y))+Math.max(...projected.map(p=>p.y)))/2;
            const halfHeight=distance*Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
            const desiredX=shell&&!compact?(chromeLeft-72)/viewport.clientWidth:0;
            const desiredY=shell?(chromeBottom-chromeTop)/viewport.clientHeight:0;
            target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld,0),(cx-desiredX)*halfHeight*camera.aspect);
            target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld,1),(cy-desiredY)*halfHeight);
        }
        if (controls) controls.target.copy(target);
        // Tighten the centred footprint to the safe map area rather than fitting
        // an off-centre initial target, which wastes width on portrait screens.
        for(let iteration=0;shell&&iteration<5;iteration++) {
            probe.position.copy(target).addScaledVector(direction,distance);probe.lookAt(target);probe.updateMatrixWorld();
            const projected=points.map(point=>point.clone().project(probe));
            const dx=!compact?(chromeLeft-72)/viewport.clientWidth:0,dy=(chromeBottom-chromeTop)/viewport.clientHeight;
            const ratio=Math.max(...projected.map(p=>Math.max(Math.abs(p.x-dx)/limitX,Math.abs(p.y-dy)/limitY)));
            if(Math.abs(ratio-1)<.025) break;
            distance*=Math.max(.5,ratio)*1.015;
        }
        if(shell) {
            distance*=compact?1.08:1.03;
            for(let iteration=0;iteration<3;iteration++) {
                probe.position.copy(target).addScaledVector(direction,distance);probe.lookAt(target);probe.updateMatrixWorld();
                const projected=points.map(point=>point.clone().project(probe));
                const cx=(Math.min(...projected.map(p=>p.x))+Math.max(...projected.map(p=>p.x)))/2;
                const cy=(Math.min(...projected.map(p=>p.y))+Math.max(...projected.map(p=>p.y)))/2;
                const halfHeight=distance*Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
                target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld,0),(cx-(compact?0:(chromeLeft-72)/viewport.clientWidth))*halfHeight*camera.aspect);
                target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld,1),(cy-(chromeBottom-chromeTop)/viewport.clientHeight)*halfHeight);
            }
            if(controls)controls.target.copy(target);
        }
        if(controls) controls.maxDistance=Math.max(1000,distance*1.2);
        return target.clone().addScaledVector(direction, distance);
    }

    /**
     * Helper to get plot details from avatar3_data.js
     */
    function getPlotDetails(plotNo) {
        const inventory = typeof avatarDataPool !== 'undefined' ? avatarDataPool.avatar3 : (typeof plotDataRawAvatar3 !== 'undefined' ? plotDataRawAvatar3 : []);
        if (Array.isArray(inventory)) {
            const found = inventory.find(p => String(p.plot_no) === String(plotNo));
            if (found) return found;
        }
        return {
            plot_no: plotNo,
            plot_size: '200.00',
            extent_sq_mtrs: '167.22',
            facing: '',
            plot_status: 'AVAILABLE',
            dim_north: "36' 0\"",
            dim_south: "36' 0\"",
            dim_east: "50' 0\"",
            dim_west: "50' 0\"",
            reference_name: 'ASPIREALTY'
        };
    }

    function getPlotStatus(detail, plotNo) {
                if (detail && detail.plot_status) {
            const s = String(detail.plot_status).toUpperCase();
            if (s.includes('SOLD') || s.includes('BOOKED')) return 'SOLD';
            if (s.includes('MORTGAGE') || s.includes('MORTAGAGE')) return 'MORTGAGE';
            if (['HOLD','REGISTERED','RESALE'].includes(s)) return s;
        }
        return 'AVAILABLE';
    }

    function getStatusColorHex(status) {
        switch (status) {
            case 'AVAILABLE': return '#1E8A4C';
            case 'BOOKED':
            case 'SOLD': return '#C62F2F';
            case 'MORTGAGE': return '#7A3FC4';
            case 'HOLD': return '#B45309';
            case 'REGISTERED': return '#475569';
            case 'RESALE': return '#0369A1';
            default: return '#1E8A4C';
        }
    }

    /**
     * Create sleek, minimal architectural plot number micro-pills (dot + number)
     */
    function createPlotNumberSprite(plotNo, hexColor) {
        // High-DPI 2x POT canvas (256x128): pure white pill, bold status-color rim,
        // and large dark navy numerals for unmistakable readability at every zoom level.
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 128;
        const ctx = canvas.getContext('2d');
        const accent = hexColor || '#1E8A4C';

        // Crisp subtle shadow for instant separation over roofs, lawns, and roads
        ctx.save();
        ctx.shadowColor = 'rgba(15, 23, 42, 0.42)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        ctx.beginPath();
        ctx.roundRect(14, 16, 228, 92, 46);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.restore();

        // Bold status-colored outline
        ctx.beginPath();
        ctx.roundRect(14, 16, 228, 92, 46);
        ctx.lineWidth = 10;
        ctx.strokeStyle = accent;
        ctx.stroke();

        // Bold high-contrast plot number filling the pill cleanly
        const text = String(plotNo);
        const fontSize = text.length >= 3 ? 64 : 74;
        ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif`;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, 128, 65);

        const texture = new THREE.CanvasTexture(canvas);
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        if (renderer) texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        if (THREE.sRGBEncoding) {
            texture.encoding = THREE.sRGBEncoding;
        }
        texture.needsUpdate = true;

        const material = new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false
        });
        const sprite = new THREE.Sprite(material);
        sprite.scale.set(1.6, 0.8, 1);
        sprite.renderOrder = 999;
        sprite.userData = { plotNo };
        return sprite;
    }

    function scalePlotLabel(label) {
        if (!camera || !renderer) return;
        label.getWorldPosition(_labelWorld);
        // Always keep visible plot pills crisp at full opacity with clear readable sizing.
        _labelView.copy(_labelWorld).applyMatrix4(camera.matrixWorldInverse);
        const depth = Math.max(.1, -_labelView.z);
        const worldPerPixel = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
            / Math.max(renderer.domElement.clientHeight, 1);
        const projectedWidth = 2.2 * calibration.scale / worldPerPixel;
        const selected = selectedPlotNo!=null && String(selectedPlotNo) === String(label.userData.plotNo);
        const showLabel = simMode !== 'walk' && (selected || projectedWidth >= 6.5);
        label.material.userData.zoomVisible = showLabel;
        const filterAlpha = label.material.userData.filterOpacityTarget ?? 1;
        label.material.opacity = filterAlpha;
        const pixels = THREE.MathUtils.clamp(projectedWidth, selected ? 28 : 20, selected ? 50 : 42);
        const size = pixels * worldPerPixel;
        label.scale.set(size * 1.25 / Math.max(calibration.scale * calibration.width, .01),
            size * 0.625 / Math.max(calibration.scale, .01), 1);
    }
    function updatePlotLabels() {
        Object.values(plotButtons).forEach(label => {
            if (simMode === 'walk') {
                label.visible = false;
                return;
            }
            scalePlotLabel(label);
            label.visible = !isLayoutOnly && label.parent.visible && (label.material.userData.zoomVisible !== false);
        });
    }

    /**
     * Initialize Three.js Scene, Camera, Renderer, Controls
     */
    function initThreeScene() {
        const container = document.getElementById('threeCanvasContainer');
        if (!container) return;

        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || (window.innerHeight - 64);
        const aspect = w / h;

        // 1. Scene - Sleek transparent 3D viewport (No solid background)
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0xd0e3f4);
        scene.fog = new THREE.Fog(0xd0e3f4, 4000, 9000);

        // 2. Camera
        camera = new THREE.PerspectiveCamera(45, aspect, 0.8, 4000);
        camera.position.set(calibration.east+110*Math.max(1, calibration.scale), 95*Math.max(1, calibration.scale), -calibration.north+110*Math.max(1, calibration.scale));

        // 3. Renderer (opaque clear avoids full-screen alpha compositing on mobile/tablet)
        renderer = new THREE.WebGLRenderer({
            antialias: !isLowPowerDevice,
            alpha: false,
            powerPreference: 'high-performance'
        });
        renderer.setClearColor(0xd0e3f4, 1);
        renderer.setSize(w, h);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isLowPowerDevice ? 1.0 : 1.25));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = true;
        if (THREE.sRGBEncoding) {
            renderer.outputEncoding = THREE.sRGBEncoding;
        }
        if (THREE.ACESFilmicToneMapping) {
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.04;
        }
        if (THREE.PMREMGenerator) {
            try {
                pmremGenerator = new THREE.PMREMGenerator(renderer);
                pmremGenerator.compileEquirectangularShader();
            } catch (_) { pmremGenerator = null; }
        }
        container.appendChild(renderer.domElement);

        // 4. OrbitControls
        controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.06;
        // Stop orbiting at 75 degrees from vertical, before the horizon.
        controls.maxPolarAngle = THREE.MathUtils.degToRad(75);
        controls.screenSpacePanning = false;
        controls.minDistance = 2.0;
        controls.maxDistance = 1000;
        controls.target.set(calibration.east, 0, -calibration.north);

        // 5. Lighting & Atmospheric Sky Dome
        setupLighting();
        setupSkyDome();

        // 6. Layout World Group (-7.30° rotation matching layout orientation)
        layoutWorldGroup = new THREE.Group();
        layoutWorldGroup.rotation.y = THREE.MathUtils.degToRad(-7.30);
        scene.add(layoutWorldGroup);
        window.layoutWorldGroup = layoutWorldGroup;
        window.scene = scene;

        // 7. Ground & Satellite Terrain
        setupGroundAndEnvironment();

        // 8. 3D Plots & Plot Buttons
        build3DPlotsAndButtons();

        // 10. Exactly ONE Roaming Car on the whole layout
        setupSingleRoamingCar();
        if (singleCarMesh) singleCarMesh.traverse(object => { object.castShadow = false; });
        setupStreetLights();
        setupDownloadedRoads();
        setupRoadDetails();
        setupPlotCompoundWalls();
        setupVillaDrivewayAprons();
        setupLayoutPerimeterWall();
        setupParkLawns();
        setupDownloadedLandscaping();
        setupEntranceArch();
        setupWalkSimulator();

        // 11. Highlight Beacon
        setupBeacon();

        // 12. Interaction Listeners
        setupEventListeners(container);
        new ResizeObserver(() => {
            if (!isActive || !container.clientWidth || !container.clientHeight) return;
            camera.aspect=container.clientWidth/container.clientHeight; camera.updateProjectionMatrix();
            renderer.setSize(container.clientWidth,container.clientHeight);
            if (!selectedPlotNo && !isCameraAnimating) {
                const preset=document.querySelector('.btn-cam-preset.active')?.dataset.preset || 'isometric';
                controls.target.copy(layoutFocusCenter()); camera.position.copy(fittedCameraPosition(CAMERA_PRESETS[preset].pos));
            }
        }).observe(container);

        // Restore the user’s placement before rendering.
        applyCalibration();
        const initialPreset = renderer.domElement.clientWidth <= 600 ? 'topDown' : 'isometric';
        document.querySelectorAll('.btn-cam-preset').forEach(button=>button.classList.toggle('active',button.dataset.preset===initialPreset));
        controls.target.copy(layoutFocusCenter()); camera.position.copy(fittedCameraPosition(CAMERA_PRESETS[initialPreset].pos)); camera.lookAt(controls.target);
        // Start Animation Loop
        startAnimationLoop();
    }

    function createSkyDomeTexture(mode) {
        const cvs = document.createElement('canvas');
        cvs.width = 512;
        cvs.height = 256;
        const ctx = cvs.getContext('2d');
        const grad = ctx.createLinearGradient(0, 0, 0, 256);

        if (mode === 'sunset') {
            grad.addColorStop(0.00, '#1e2952');
            grad.addColorStop(0.28, '#5b4b73');
            grad.addColorStop(0.46, '#c46c5c');
            grad.addColorStop(0.55, '#f2a26c');
            grad.addColorStop(0.64, '#f7c58e');
            grad.addColorStop(1.00, '#8d6448');
        } else if (mode === 'night') {
            grad.addColorStop(0.00, '#040a17');
            grad.addColorStop(0.35, '#091529');
            grad.addColorStop(0.54, '#132540');
            grad.addColorStop(1.00, '#070f1d');
        } else {
            grad.addColorStop(0.00, '#3a7cc2');
            grad.addColorStop(0.22, '#62a1df');
            grad.addColorStop(0.44, '#9ec9ed');
            grad.addColorStop(0.53, '#d6e7f5');
            grad.addColorStop(0.62, '#c8dff0');
            grad.addColorStop(1.00, '#8aa5b8');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 256);

        if (mode === 'night') {
            for (let i = 0; i < 240; i++) {
                const sx = (i * 97 + (i % 7) * 31) % 512;
                const sy = ((i * 53 + (i % 11) * 17) % 126) + 2;
                const sr = (i % 9 === 0) ? 1.45 : (i % 3 === 0 ? 1.0 : 0.65);
                const alpha = 0.35 + ((i * 29) % 65) / 100;
                ctx.fillStyle = `rgba(235,244,255,${alpha.toFixed(2)})`;
                ctx.beginPath();
                ctx.arc(sx, sy, sr, 0, Math.PI * 2);
                ctx.fill();
            }
        } else {
            // Subtle sun glow on horizon-side sky
            const sunX = mode === 'sunset' ? 140 : 350;
            const sunY = mode === 'sunset' ? 128 : 88;
            const sg = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, mode === 'sunset' ? 130 : 96);
            sg.addColorStop(0.0, mode === 'sunset' ? 'rgba(255,232,175,0.68)' : 'rgba(255,250,235,0.48)');
            sg.addColorStop(0.35, mode === 'sunset' ? 'rgba(255,180,108,0.28)' : 'rgba(255,245,220,0.16)');
            sg.addColorStop(1.0, 'rgba(255,255,255,0)');
            ctx.fillStyle = sg;
            ctx.fillRect(0, 0, 512, 256);

            // Soft layered wispy cumulus clouds above horizon
            const cloudColor = mode === 'sunset' ? [255, 206, 170] : [255, 255, 255];
            const shadowColor = mode === 'sunset' ? [168, 92, 92] : [184, 206, 228];
            const bands = [
                { cx: 68, cy: 108, rx: 46, ry: 9 },
                { cx: 185, cy: 96, rx: 62, ry: 11 },
                { cx: 315, cy: 112, rx: 52, ry: 9 },
                { cx: 438, cy: 98, rx: 58, ry: 10 },
                { cx: 118, cy: 84, rx: 38, ry: 7 },
                { cx: 268, cy: 78, rx: 44, ry: 8 },
                { cx: 392, cy: 118, rx: 42, ry: 7 },
                { cx: 26, cy: 94, rx: 34, ry: 7 }
            ];
            bands.forEach((b, idx) => {
                // Soft underside shadow puff
                ctx.fillStyle = `rgba(${shadowColor[0]},${shadowColor[1]},${shadowColor[2]},0.16)`;
                ctx.beginPath();
                ctx.ellipse(b.cx, b.cy + b.ry * 0.35, b.rx * 0.95, b.ry * 0.55, 0, 0, Math.PI * 2);
                ctx.fill();
                // Multi-lobe sunlit cloud body
                for (let k = -2; k <= 2; k++) {
                    const lx = b.cx + k * b.rx * 0.28;
                    const ly = b.cy - Math.cos(k * 0.72) * b.ry * 0.38 + ((idx + k) % 2) * 1.4;
                    const r = b.rx * (0.28 - Math.abs(k) * 0.03);
                    const cg = ctx.createRadialGradient(lx, ly - r * 0.12, r * 0.08, lx, ly, r);
                    cg.addColorStop(0.0, `rgba(${cloudColor[0]},${cloudColor[1]},${cloudColor[2]},${mode === 'sunset' ? 0.36 : 0.42})`);
                    cg.addColorStop(0.6, `rgba(${cloudColor[0]},${cloudColor[1]},${cloudColor[2]},0.16)`);
                    cg.addColorStop(1.0, `rgba(${cloudColor[0]},${cloudColor[1]},${cloudColor[2]},0)`);
                    ctx.fillStyle = cg;
                    ctx.beginPath();
                    ctx.ellipse(lx, ly, r * 1.25, b.ry * (1.2 - Math.abs(k) * 0.14), 0, 0, Math.PI * 2);
                    ctx.fill();
                }
            });
        }

        const tex = new THREE.CanvasTexture(cvs);
        if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
        tex.needsUpdate = true;
        return tex;
    }

    function getSkyDomeTexture(mode) {
        const key = ['day', 'sunset', 'night'].includes(mode) ? mode : 'day';
        if (!skyDomeTextures[key]) skyDomeTextures[key] = createSkyDomeTexture(key);
        return skyDomeTextures[key];
    }

    function createSkyEnvTexture(mode) {
        if (!pmremGenerator) return null;
        const cvs = document.createElement('canvas');
        cvs.width = 256;
        cvs.height = 128;
        const ctx = cvs.getContext('2d');
        const grad = ctx.createLinearGradient(0, 0, 0, 128);
        if (mode === 'sunset') {
            grad.addColorStop(0.00, '#2a335e');
            grad.addColorStop(0.32, '#8b5e6d');
            grad.addColorStop(0.50, '#f3a469');
            grad.addColorStop(0.58, '#8a684f');
            grad.addColorStop(1.00, '#443528');
        } else if (mode === 'night') {
            grad.addColorStop(0.00, '#071122');
            grad.addColorStop(0.45, '#12243e');
            grad.addColorStop(0.55, '#182636');
            grad.addColorStop(1.00, '#080e18');
        } else {
            grad.addColorStop(0.00, '#4b8cd0');
            grad.addColorStop(0.28, '#8fc0ea');
            grad.addColorStop(0.49, '#dfecf8');
            grad.addColorStop(0.55, '#8c8a72');
            grad.addColorStop(1.00, '#5a5f48');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 256, 128);
        if (mode !== 'night') {
            const sx = mode === 'sunset' ? 68 : 178;
            const sy = mode === 'sunset' ? 60 : 34;
            const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, 42);
            sg.addColorStop(0.0, mode === 'sunset' ? 'rgba(255,232,180,0.95)' : 'rgba(255,250,236,0.92)');
            sg.addColorStop(0.4, mode === 'sunset' ? 'rgba(255,176,108,0.35)' : 'rgba(255,244,220,0.28)');
            sg.addColorStop(1.0, 'rgba(255,255,255,0)');
            ctx.fillStyle = sg;
            ctx.fillRect(0, 0, 256, 128);
        }
        const eqTex = new THREE.CanvasTexture(cvs);
        if (THREE.EquirectangularReflectionMapping) eqTex.mapping = THREE.EquirectangularReflectionMapping;
        if (THREE.sRGBEncoding) eqTex.encoding = THREE.sRGBEncoding;
        const rt = pmremGenerator.fromEquirectangular(eqTex);
        eqTex.dispose();
        return rt.texture;
    }

    function getSkyEnvTexture(mode) {
        if (!pmremGenerator) return null;
        const key = ['day', 'sunset', 'night'].includes(mode) ? mode : 'day';
        if (!skyEnvTextures[key]) {
            try { skyEnvTextures[key] = createSkyEnvTexture(key); } catch (_) { skyEnvTextures[key] = null; }
        }
        return skyEnvTextures[key];
    }

    function setupSkyDome() {
        if (!scene || skyDomeMesh) return;
        const geo = new THREE.SphereGeometry(2800, 28, 16);
        const mat = new THREE.MeshBasicMaterial({
            map: getSkyDomeTexture(currentLightingMode),
            side: THREE.BackSide,
            depthWrite: false,
            fog: false,
            toneMapped: false
        });
        skyDomeMesh = new THREE.Mesh(geo, mat);
        skyDomeMesh.name = 'AtmosphericSkyDome';
        skyDomeMesh.renderOrder = -10;
        scene.add(skyDomeMesh);
        const envTex = getSkyEnvTexture(currentLightingMode);
        if (envTex) scene.environment = envTex;
    }

    /**
     * Setup Sun & Ambient Lighting
     */
    function setupLighting() {
        lights.ambient = new THREE.AmbientLight(0xedf3fa, 0.28);
        scene.add(lights.ambient);

        lights.sun = new THREE.DirectionalLight(0xfff5e4, 0.92);
        lights.sun.position.set(120, 220, 100);
        lights.sun.castShadow = true;
        const shadowSize = isLowPowerDevice ? 1024 : 2048;
        lights.sun.shadow.mapSize.width = shadowSize;
        lights.sun.shadow.mapSize.height = shadowSize;
        lights.sun.shadow.camera.near = 10;
        lights.sun.shadow.camera.far = 700;
        const d = 380;
        lights.sun.shadow.camera.left = -d;
        lights.sun.shadow.camera.right = d;
        lights.sun.shadow.camera.top = d;
        lights.sun.shadow.camera.bottom = -d;
        lights.sun.target.position.set(calibration.east, 0, -calibration.north);
        scene.add(lights.sun.target);
        lights.sun.shadow.bias = -0.00035;
        scene.add(lights.sun);

        lights.hemi = new THREE.HemisphereLight(0xb4d7f7, 0x6f6850, 0.34);
        scene.add(lights.hemi);
    }

    function applyLightingMode(mode) {
        currentLightingMode = mode;
        if (renderer) renderer.shadowMap.needsUpdate = true;
        const palette = {
            day: { sky: 0xd0e3f4, hemiSky: 0xb4d7f7, hemiGround: 0x6f6850, ground: 0xffffff, hemi: 0.34, exp: 1.04 },
            sunset: { sky: 0xe6a173, hemiSky: 0xf4b289, hemiGround: 0x6b4a36, ground: 0xffc08c, hemi: 0.28, exp: 0.96 },
            night: { sky: 0x091628, hemiSky: 0x26446b, hemiGround: 0x162030, ground: 0x354c78, hemi: 0.16, exp: 0.95 }
        }[mode] || { sky: 0xd0e3f4, hemiSky: 0xb4d7f7, hemiGround: 0x6f6850, ground: 0xffffff, hemi: 0.34, exp: 1.04 };
        if (renderer && THREE.ACESFilmicToneMapping) renderer.toneMappingExposure = palette.exp;
        scene.background = new THREE.Color(palette.sky);
        scene.fog = new THREE.Fog(palette.sky, 4000, 9000);
        if (skyDomeMesh && skyDomeMesh.material) {
            skyDomeMesh.material.map = getSkyDomeTexture(mode);
            skyDomeMesh.material.needsUpdate = true;
        }
        const envTex = getSkyEnvTexture(mode);
        if (envTex) scene.environment = envTex;
        lights.hemi.intensity = palette.hemi;
        lights.hemi.color.set(palette.hemiSky);
        if (lights.hemi.groundColor) lights.hemi.groundColor.set(palette.hemiGround);

        if (mode === 'day') {
            lights.sun.intensity = 0.92;
            lights.sun.color.set(0xfff5e4);
            lights.sun.position.set(120, 220, 100);
            lights.ambient.intensity = 0.28;
            lights.ambient.color.set(0xedf3fa);
            if (headlightMat) headlightMat.emissiveIntensity = 1.0;
            if (taillightMat) taillightMat.emissiveIntensity = 1.0;
        } else if (mode === 'sunset') {
            lights.sun.intensity = 1.6;
            lights.sun.color.set(0xf97316);
            lights.sun.position.set(220, 60, -40);
            lights.ambient.intensity = 0.72;
            lights.ambient.color.set(0xfed7aa);
            if (headlightMat) headlightMat.emissiveIntensity = 2.4;
            if (taillightMat) taillightMat.emissiveIntensity = 2.2;
        } else if (mode === 'night') {
            lights.sun.intensity = 0.15;
            lights.sun.color.set(0x38bdf8);
            lights.sun.position.set(-60, 140, -60);
            lights.ambient.intensity = 0.45;
            lights.ambient.color.set(0x1e293b);
            if (headlightMat) headlightMat.emissiveIntensity = 3.6;
            if (taillightMat) taillightMat.emissiveIntensity = 3.0;
        }

        // Image-backed Basic materials ignore lights, so tint both ground maps explicitly.
        if (groundMesh && groundMesh.material) groundMesh.material.color.set(palette.ground);
        const aerialGround = scene.getObjectByName('Avatar3SatelliteTerrain');
        if (aerialGround) aerialGround.material.color.set(palette.ground);
        updateStreetLightGlow();
    }

    // NOAA fractional-year approximation. Coordinates are the existing project bounds;
    // world +X is east and -Z north. This models the sun, not surveyed building shadows.
    function solarPosition(dateString, hour) {
        const date = new Date(dateString + 'T12:00:00Z');
        if (!Number.isFinite(date.getTime())) return null;
        const year = date.getUTCFullYear();
        const day = (Date.UTC(year,date.getUTCMonth(),date.getUTCDate())-Date.UTC(year,0,0))/86400000;
        const days = (Date.UTC(year+1,0,1)-Date.UTC(year,0,1))/86400000;
        const g = 2*Math.PI/days*(day-1+(hour-12)/24);
        const eq = 229.18*(.000075+.001868*Math.cos(g)-.032077*Math.sin(g)-.014615*Math.cos(2*g)-.040849*Math.sin(2*g));
        const dec = .006918-.399912*Math.cos(g)+.070257*Math.sin(g)-.006758*Math.cos(2*g)+.000907*Math.sin(2*g)-.002697*Math.cos(3*g)+.00148*Math.sin(3*g);
        const lat = 16.931355*Math.PI/180;
        const ha = (hour*60+eq+4*78.538005-60*5.5)/4*Math.PI/180-Math.PI;
        const east = -Math.cos(dec)*Math.sin(ha);
        const north = Math.cos(lat)*Math.sin(dec)-Math.sin(lat)*Math.cos(dec)*Math.cos(ha);
        const up = Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos(ha);
        return {east,north,up,elevation:Math.asin(up)*180/Math.PI,azimuth:(Math.atan2(east,north)*180/Math.PI+360)%360};
    }
    let sunMarker;
    window.disableAvatar3Sun = () => { if (sunMarker) sunMarker.visible=false; if(scene && lights.sun) applyLightingMode('day'); };
    window.setAvatar3Sun = (date, hour) => {
        if (!scene || !lights.sun) return null;
        const position = solarPosition(date,hour); if (!position) return null;
        currentLightingMode = 'day';
        const center = new THREE.Vector3(calibration.east,0,-calibration.north);
        lights.sun.target.position.copy(center); scene.add(lights.sun.target);
        lights.sun.position.copy(center).add(new THREE.Vector3(position.east,position.up,-position.north).multiplyScalar(220));
        lights.sun.intensity = position.up > 0 ? 1.2 : 0;
        lights.sun.color.set(0xffffff); lights.ambient.intensity=.4; lights.hemi.intensity=.3;
        if (!sunMarker) {
            sunMarker = new THREE.Mesh(new THREE.SphereGeometry(12,16,12),new THREE.MeshBasicMaterial({color:0xf6bc44})); scene.add(sunMarker);
        }
        sunMarker.userData.direction = new THREE.Vector3(position.east,position.up,-position.north);
        sunMarker.position.copy(camera.position).addScaledVector(sunMarker.userData.direction,1800);
        sunMarker.visible = position.up>0;
        renderer.shadowMap.needsUpdate=true;
        return position;
    };

    /**
     * Helper to load textures safely from Base64 or external file
     */
    function loadTextureSafe(b64Data, fallbackUrl, callback) {
        const hasB64 = (typeof b64Data === 'string' && b64Data.length > 50);
        const src = hasB64 ? b64Data : fallbackUrl;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            const tex = new THREE.Texture(img);
            tex.anisotropy = 8;
            if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
            tex.needsUpdate = true;
            callback(tex);
        };
        img.onerror = (err) => {
            console.warn('Primary texture load failed, trying fallback...', err);
            if (fallbackUrl && src !== fallbackUrl) {
                const fbImg = new Image();
                fbImg.crossOrigin = 'anonymous';
                fbImg.onload = () => {
                    const tex = new THREE.Texture(fbImg);
                    tex.anisotropy = 8;
                    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
                    tex.needsUpdate = true;
                    callback(tex);
                };
                fbImg.src = fallbackUrl;
            }
        };
        img.src = src;
    }

    /**
     * Setup Blueprint Layout Plane (Transparent Background Cutout)
     */

    function removeExteriorWhite(texture) {
        const image = texture.image;
        if (!image || !image.width || !image.height) return texture;
        try {
            const canvas = document.createElement('canvas');
            canvas.width = image.width; canvas.height = image.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(image, 0, 0);
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const width = canvas.width, height = canvas.height, count = width*height;
            const visited = new Uint8Array(count), queue = new Uint32Array(count);
            let head = 0, tail = 0;
            function visit(index) {
                if (visited[index]) return;
                visited[index] = 1;
                const offset = index*4, data = pixels.data;
                if (data[offset+3] === 0 || (data[offset] >= 235 && data[offset+1] >= 235 && data[offset+2] >= 235)) {
                    data[offset+3] = 0; queue[tail++] = index;
                }
            }
            for (let x = 0; x < width; x++) { visit(x); visit((height-1)*width+x); }
            for (let y = 0; y < height; y++) { visit(y*width); visit(y*width+width-1); }
            while (head < tail) {
                const index = queue[head++], x = index%width;
                if (x) visit(index-1);
                if (x < width-1) visit(index+1);
                if (index >= width) visit(index-width);
                if (index < count-width) visit(index+width);
            }
            ctx.putImageData(pixels, 0, 0);
            const cutout = new THREE.CanvasTexture(canvas);
            cutout.encoding = THREE.sRGBEncoding;
            cutout.anisotropy = renderer.capabilities.getMaxAnisotropy();
            texture.dispose();
            return cutout;
        } catch (error) {
            console.warn('Could not remove layout exterior:', error);
            return texture;
        }
    }

    function setupGroundAndEnvironment() {
        setupSatelliteBackdrop();
        // Blueprint Layout Ground Plane - Cutout layout with transparent background
        const layoutGeo = new THREE.PlaneGeometry(LAYOUT_WIDTH, LAYOUT_HEIGHT, 16, 16);
        const layoutMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            side: THREE.DoubleSide,
            transparent: true,
            alphaTest: 0.05,
            fog: false,
            depthWrite: false,
            depthTest: true, polygonOffset: false,
            toneMapped: false
        });
        groundMesh = new THREE.Mesh(layoutGeo, layoutMat);
        groundMesh.rotation.x = -Math.PI / 2;
        groundMesh.position.set(0, 0.02, 0);
        groundMesh.renderOrder = 10;
        layoutWorldGroup.add(groundMesh);
        const shadowSurface = new THREE.Mesh(layoutGeo.clone(), new THREE.ShadowMaterial({opacity:.44, depthWrite:false}));
        shadowSurface.rotation.x = -Math.PI/2; shadowSurface.position.y=.04;
        shadowSurface.receiveShadow=true; shadowSurface.renderOrder=11;
        shadowSurface.name = 'LayoutShadowSurface';
        layoutWorldGroup.add(shadowSurface);

        // Load 3D-only clean green plot base (no blue tint or numbers below houses);
        // falls back cleanly if bundle isn't present. Schematic & Satellite stay untouched.
        const layoutB64 = (typeof AVATAR3_LAYOUT_TEXTURE_B64 !== 'undefined') ? AVATAR3_LAYOUT_TEXTURE_B64 : null;
        loadTextureSafe(window.AVATAR3_3D_GROUND_B64 || window.AVATAR3_LAYOUT_SVG_DATA || layoutB64, 'avatar3_satellite_overlay-park1.svg', (tex) => {
            groundMesh.material.map = removeExteriorWhite(tex);
            groundMesh.material.needsUpdate = true;
        });

    }

    /**
     * Synthesize seamless tangent-space normalMap + calibrated roughnessMap (DataTextures, LinearEncoding)
     * from any Canvas or loaded HTMLImageElement. Cached via WeakMap so every texture is computed once.
     */
    const _pbrMapCache = new WeakMap();
    function derivePBRMaps(source, opts = {}) {
        if (!source || !source.width || !source.height) return { normalMap: null, roughnessMap: null };
        const maxSize = opts.maxSize || 256;
        const strength = opts.normalStrength !== undefined ? opts.normalStrength : 2.4;
        const minRough = opts.minRough !== undefined ? opts.minRough : 0.52;
        const maxRough = opts.maxRough !== undefined ? opts.maxRough : 0.94;
        const invertHeight = !!opts.invertHeight;
        const invertRough = !!opts.invertRough;
        const key = `${maxSize}:${strength}:${minRough}:${maxRough}:${invertHeight ? 1 : 0}:${invertRough ? 1 : 0}`;
        let entry = _pbrMapCache.get(source);
        if (!entry) { entry = {}; _pbrMapCache.set(source, entry); }
        if (entry[key]) {
            const cached = entry[key];
            if (opts.repeat && cached.normalMap) {
                const n = cached.normalMap.clone(); n.repeat.copy(opts.repeat); n.needsUpdate = true;
                const r = cached.roughnessMap.clone(); r.repeat.copy(opts.repeat); r.needsUpdate = true;
                return { normalMap: n, roughnessMap: r };
            }
            return cached;
        }
        try {
            const pot = v => { let p = 32; while (p * 2 <= v && p * 2 <= maxSize) p *= 2; return p; };
            const w = pot(source.width);
            const h = pot(source.height);
            const cvs = document.createElement('canvas');
            cvs.width = w; cvs.height = h;
            const ctx = cvs.getContext('2d');
            ctx.drawImage(source, 0, 0, w, h);
            const data = ctx.getImageData(0, 0, w, h).data;
            const lum = new Float32Array(w * h);
            for (let i = 0; i < w * h; i++) {
                const o = i * 4;
                const l = (0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) / 255;
                lum[i] = invertHeight ? (1.0 - l) : l;
            }
            const nBuf = new Uint8Array(w * h * 4);
            const rBuf = new Uint8Array(w * h * 4);
            const at = (x, y) => lum[((y + h) % h) * w + ((x + w) % w)];
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const tl = at(x - 1, y - 1), tc = at(x, y - 1), tr = at(x + 1, y - 1);
                    const ml = at(x - 1, y),                          mr = at(x + 1, y);
                    const bl = at(x - 1, y + 1), bc = at(x, y + 1), br = at(x + 1, y + 1);
                    const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
                    const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
                    let nx = -gx * strength;
                    let ny = -gy * strength;
                    let nz = 1.0;
                    const invLen = 1.0 / Math.hypot(nx, ny, nz);
                    nx *= invLen; ny *= invLen; nz *= invLen;
                    const idx = (y * w + x) * 4;
                    nBuf[idx]     = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
                    nBuf[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
                    nBuf[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
                    nBuf[idx + 3] = 255;

                    const hVal = lum[y * w + x];
                    const t = invertRough ? hVal : (1.0 - hVal);
                    const rv = Math.max(0, Math.min(255, Math.round((minRough + (maxRough - minRough) * t) * 255)));
                    rBuf[idx] = rv; rBuf[idx + 1] = rv; rBuf[idx + 2] = rv; rBuf[idx + 3] = 255;
                }
            }
            const maxAniso = Math.min(16, renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
            const makeDT = buf => {
                const tex = new THREE.DataTexture(buf, w, h, THREE.RGBAFormat);
                tex.wrapS = THREE.RepeatWrapping;
                tex.wrapT = THREE.RepeatWrapping;
                tex.minFilter = THREE.LinearMipmapLinearFilter;
                tex.magFilter = THREE.LinearFilter;
                tex.generateMipmaps = true;
                tex.anisotropy = maxAniso;
                if (THREE.LinearEncoding !== undefined) tex.encoding = THREE.LinearEncoding;
                if (opts.repeat) tex.repeat.copy(opts.repeat);
                tex.needsUpdate = true;
                return tex;
            };
            const res = { normalMap: makeDT(nBuf), roughnessMap: makeDT(rBuf) };
            entry[key] = res;
            return res;
        } catch (_) {
            return { normalMap: null, roughnessMap: null };
        }
    }

    /**
     * Build a procedural architectural PBR texture library (512x512 POT CanvasTextures +
     * true tangent-space normalMap & calibrated roughnessMap pairs).
     */
    function createArchitecturalTextures() {
        const maxAniso = Math.min(16, renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
        const makeTex = (cvs, rx = 1, ry = 1) => {
            const t = new THREE.CanvasTexture(cvs);
            t.wrapS = THREE.RepeatWrapping;
            t.wrapT = THREE.RepeatWrapping;
            t.repeat.set(rx, ry);
            t.anisotropy = maxAniso;
            t.minFilter = THREE.LinearMipmapLinearFilter;
            t.magFilter = THREE.LinearFilter;
            t.generateMipmaps = true;
            if (THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
            t.needsUpdate = true;
            return t;
        };
        const rand = s => { const x = Math.sin(s * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

        // 1. Warm fine architectural limestone/stucco plaster (1024px)
        const stCvs = document.createElement('canvas'); stCvs.width = 1024; stCvs.height = 1024;
        const stCtx = stCvs.getContext('2d');
        stCtx.fillStyle = '#ddd6c9'; stCtx.fillRect(0, 0, 1024, 1024);
        for (let i = 0; i < 18000; i++) {
            const x = rand(i * 1.31) * 1024, y = rand(i * 2.17) * 1024;
            const sz = 1 + (i % 3);
            const v = i % 2 === 0 ? 255 : 136;
            stCtx.fillStyle = `rgba(${v},${v - 4},${v - 10},${(0.03 + rand(i * 3.1) * 0.06).toFixed(3)})`;
            stCtx.fillRect(x, y, sz, sz);
        }
        stCtx.strokeStyle = 'rgba(130,118,100,0.085)';
        for (let i = 0; i < 220; i++) {
            const x = rand(i * 7.3) * 1024, y = rand(i * 5.9) * 1024;
            stCtx.beginPath(); stCtx.moveTo(x, y); stCtx.lineTo(x + 36 + rand(i) * 58, y + (rand(i * 4.1) - 0.5) * 18); stCtx.stroke();
        }
        const stuccoTex = makeTex(stCvs, 2, 1);

        // 2. Luxury coursed sandstone ashlar blocks (1024px)
        const asCvs = document.createElement('canvas'); asCvs.width = 1024; asCvs.height = 1024;
        const asCtx = asCvs.getContext('2d');
        asCtx.fillStyle = '#756a5b'; asCtx.fillRect(0, 0, 1024, 1024);
        const aTones = ['#d2c6b0', '#c7ba9f', '#dacfb9', '#bfb198', '#cfc2ab'];
        for (let r = 0; r < 6; r++) {
            const rh = 1024 / 6;
            const off = (r % 2) * 128;
            for (let c = -1; c <= 4; c++) {
                const bx = c * 256 + off, by = r * rh;
                asCtx.fillStyle = aTones[(r * 3 + c + 9) % aTones.length];
                asCtx.fillRect(bx + 6, by + 6, 244, rh - 12);
                asCtx.fillStyle = 'rgba(255,250,240,0.18)';
                asCtx.fillRect(bx + 6, by + 6, 244, 7);
                asCtx.fillStyle = 'rgba(70,58,42,0.18)';
                asCtx.fillRect(bx + 6, by + rh - 13, 244, 7);
            }
        }
        for (let i = 0; i < 14000; i++) {
            const x = rand(i * 4.1) * 1024, y = rand(i * 6.7) * 1024;
            asCtx.fillStyle = i % 2 ? 'rgba(255,248,235,0.065)' : 'rgba(60,50,38,0.075)';
            asCtx.fillRect(x, y, 2 + (i % 2), 2);
        }
        const sandstoneAshlarTex = makeTex(asCvs, 3, 1);

        // 3. Flamed charcoal granite (512px)
        const grCvs = document.createElement('canvas'); grCvs.width = 512; grCvs.height = 512;
        const grCtx = grCvs.getContext('2d');
        grCtx.fillStyle = '#3c434d'; grCtx.fillRect(0, 0, 512, 512);
        const gSpeck = ['#252a31', '#545d68', '#68717c', '#1e2228', '#838b96'];
        for (let i = 0; i < 14000; i++) {
            grCtx.fillStyle = gSpeck[i % gSpeck.length];
            const sz = (i % 5 === 0) ? 3 : 2;
            grCtx.fillRect(rand(i * 1.7) * 512, rand(i * 2.9) * 512, sz, sz);
        }
        const graniteTex = makeTex(grCvs, 3, 1);

        // 4. Oiled natural teak deck planks (1024px)
        const tmCvs = document.createElement('canvas'); tmCvs.width = 1024; tmCvs.height = 1024;
        const tmCtx = tmCvs.getContext('2d');
        const pTones = ['#8f5f32', '#82542b', '#9a6839', '#7b4f28', '#8b5c30'];
        for (let p = 0; p < 8; p++) {
            const py = p * 128;
            tmCtx.fillStyle = pTones[p % pTones.length];
            tmCtx.fillRect(0, py, 1024, 124);
            tmCtx.fillStyle = '#3b2412';
            tmCtx.fillRect(0, py + 124, 1024, 4);
            for (let g = 0; g < 36; g++) {
                tmCtx.fillStyle = g % 2 ? 'rgba(55,30,10,0.14)' : 'rgba(215,165,105,0.11)';
                tmCtx.fillRect(0, py + rand(p * 31 + g) * 116, 1024, 2 + (g % 2));
            }
            tmCtx.fillStyle = 'rgba(255,220,175,0.12)';
            tmCtx.fillRect(0, py + 2, 1024, 3);
        }
        const timberTex = makeTex(tmCvs, 1, 1);

        // 5. Fine sunlit quartz playground sand (512px)
        const snCvs = document.createElement('canvas'); snCvs.width = 512; snCvs.height = 512;
        const snCtx = snCvs.getContext('2d');
        snCtx.fillStyle = '#e5cb8d'; snCtx.fillRect(0, 0, 512, 512);
        for (let y = 0; y < 512; y += 10) {
            snCtx.fillStyle = (y / 10) % 2 ? 'rgba(255,248,220,0.18)' : 'rgba(175,138,76,0.14)';
            snCtx.fillRect(0, y, 512, 5);
        }
        for (let i = 0; i < 11000; i++) {
            snCtx.fillStyle = i % 3 === 0 ? '#f6e7bf' : (i % 3 === 1 ? '#c8a862' : '#d8ba76');
            snCtx.fillRect(rand(i * 3.7) * 512, rand(i * 5.3) * 512, 2, 2);
        }
        const sandTex = makeTex(snCvs, 2, 2);

        // 6. Dense botanical foliage cluster texture (512px)
        const foCvs = document.createElement('canvas'); foCvs.width = 512; foCvs.height = 512;
        const foCtx = foCvs.getContext('2d');
        foCtx.fillStyle = '#7e9978'; foCtx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 4200; i++) {
            const fx = rand(i * 2.3) * 512, fy = rand(i * 4.9) * 512;
            const rr = 3.5 + rand(i * 1.1) * 8;
            const sh = Math.round(88 + rand(i * 7.7) * 120);
            foCtx.fillStyle = `rgb(${Math.round(sh * 0.78)},${Math.min(255, sh + 18)},${Math.round(sh * 0.70)})`;
            foCtx.beginPath(); foCtx.arc(fx, fy, rr, 0, Math.PI * 2); foCtx.fill();
        }
        const foliageTex = makeTex(foCvs, 2, 2);

        // 7. Rich dark pine bark-chip mulch texture (512px)
        const muCvs = document.createElement('canvas'); muCvs.width = 512; muCvs.height = 512;
        const muCtx = muCvs.getContext('2d');
        muCtx.fillStyle = '#36261a'; muCtx.fillRect(0, 0, 512, 512);
        const mCols = ['#563e2a', '#483322', '#644933', '#2e2016', '#5e4229'];
        for (let i = 0; i < 2800; i++) {
            muCtx.save();
            muCtx.translate(rand(i * 2.1) * 512, rand(i * 3.3) * 512);
            muCtx.rotate(rand(i * 5.7) * Math.PI);
            muCtx.fillStyle = mCols[i % mCols.length];
            muCtx.fillRect(-7, -3, 14 + rand(i) * 8, 6);
            muCtx.restore();
        }
        const mulchTex = makeTex(muCvs, 2, 2);

        // 8. Weathered mottled river-granite boulder texture (512px)
        const boCvs = document.createElement('canvas'); boCvs.width = 512; boCvs.height = 512;
        const boCtx = boCvs.getContext('2d');
        boCtx.fillStyle = '#757774'; boCtx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 3600; i++) {
            const v = Math.round(74 + rand(i * 6.1) * 92);
            boCtx.fillStyle = `rgba(${v},${v + 2},${v - 2},0.34)`;
            const rr = 3 + rand(i * 1.9) * 14;
            boCtx.beginPath(); boCtx.arc(rand(i * 3.1) * 512, rand(i * 4.7) * 512, rr, 0, Math.PI * 2); boCtx.fill();
        }
        const boulderTex = makeTex(boCvs, 1, 1);

        const stPBR = derivePBRMaps(stCvs, { maxSize: 512, normalStrength: 2.8, minRough: 0.60, maxRough: 0.94, repeat: stuccoTex.repeat });
        const asPBR = derivePBRMaps(asCvs, { maxSize: 512, normalStrength: 3.6, minRough: 0.58, maxRough: 0.96, repeat: sandstoneAshlarTex.repeat });
        const grPBR = derivePBRMaps(grCvs, { maxSize: 512, normalStrength: 2.5, minRough: 0.40, maxRough: 0.86, repeat: graniteTex.repeat });
        const tmPBR = derivePBRMaps(tmCvs, { maxSize: 512, normalStrength: 3.2, minRough: 0.42, maxRough: 0.90, repeat: timberTex.repeat });
        const snPBR = derivePBRMaps(snCvs, { maxSize: 512, normalStrength: 2.3, minRough: 0.82, maxRough: 0.98, repeat: sandTex.repeat });
        const foPBR = derivePBRMaps(foCvs, { maxSize: 512, normalStrength: 3.0, minRough: 0.70, maxRough: 0.96, repeat: foliageTex.repeat });
        const muPBR = derivePBRMaps(muCvs, { maxSize: 512, normalStrength: 3.4, minRough: 0.84, maxRough: 0.98, repeat: mulchTex.repeat });
        const boPBR = derivePBRMaps(boCvs, { maxSize: 512, normalStrength: 3.6, minRough: 0.62, maxRough: 0.96, repeat: boulderTex.repeat });

        return {
            stuccoTex, stuccoNormal: stPBR.normalMap, stuccoRough: stPBR.roughnessMap,
            sandstoneAshlarTex, sandstoneNormal: asPBR.normalMap, sandstoneRough: asPBR.roughnessMap,
            graniteTex, graniteNormal: grPBR.normalMap, graniteRough: grPBR.roughnessMap,
            timberTex, timberNormal: tmPBR.normalMap, timberRough: tmPBR.roughnessMap,
            sandTex, sandNormal: snPBR.normalMap, sandRough: snPBR.roughnessMap,
            foliageTex, foliageNormal: foPBR.normalMap, foliageRough: foPBR.roughnessMap,
            mulchTex, mulchNormal: muPBR.normalMap, mulchRough: muPBR.roughnessMap,
            boulderTex, boulderNormal: boPBR.normalMap, boulderRough: boPBR.roughnessMap
        };
    }

    function getArchitecturalTextures() {
        if (!_cachedArchTextures) _cachedArchTextures = createArchitecturalTextures();
        return _cachedArchTextures;
    }

    /**
     * Build GPU-instanced architectural compound walls on EVERY plot dividing line.
     * Coordinates are extracted pixel-exact from the layout image (avatar3_compound_walls_data.js).
     * Uses only 4 InstancedMesh draw calls for all 180 wall runs + corner pillars.
     */
    function setupPlotCompoundWalls() {
        const segs = window.AVATAR3_COMPOUND_WALLS;
        if (!layoutWorldGroup || !Array.isArray(segs) || !segs.length) return;
        const old = layoutWorldGroup.getObjectByName('PlotCompoundWalls');
        if (old) layoutWorldGroup.remove(old);

        const wallGroup = new THREE.Group();
        wallGroup.name = 'PlotCompoundWalls';
        layoutWorldGroup.add(wallGroup);

        const wallH = 0.60;
        const wallThick = 0.105;
        const capH = 0.08;
        const capThick = 0.155;
        const pillarW = 0.21;
        const pillarH = 0.72;
        const pillarCapW = 0.26;

        const { stuccoTex, stuccoNormal, stuccoRough, graniteTex, graniteNormal, graniteRough } = getArchitecturalTextures();
        const wallStucco = stuccoTex.clone(); wallStucco.repeat.set(6, 2); wallStucco.needsUpdate = true;
        const wallNorm = stuccoNormal ? stuccoNormal.clone() : null;
        if (wallNorm) { wallNorm.repeat.set(6, 2); wallNorm.needsUpdate = true; }
        const wallRough = stuccoRough ? stuccoRough.clone() : null;
        if (wallRough) { wallRough.repeat.set(6, 2); wallRough.needsUpdate = true; }

        // Convert sRGB hex -> linear so walls never blow out to pure white under day sun + ambient
        const wallColor = new THREE.Color(0xcabfae);
        const capColor = new THREE.Color(0x3a4350);
        if (THREE.sRGBEncoding && wallColor.convertSRGBToLinear) {
            wallColor.convertSRGBToLinear();
            capColor.convertSRGBToLinear();
        }
        const plasterMat = new THREE.MeshStandardMaterial({
            map: wallStucco, normalMap: wallNorm, normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: wallRough, roughness: wallRough ? 1.0 : 0.90,
            color: wallColor, metalness: 0.0, envMapIntensity: 0.28, fog: false
        });
        const copingMat = new THREE.MeshStandardMaterial({
            map: graniteTex, normalMap: graniteNormal, normalScale: new THREE.Vector2(0.75, 0.75),
            roughnessMap: graniteRough, roughness: graniteRough ? 1.0 : 0.84,
            color: capColor, metalness: 0.06, envMapIntensity: 0.34, fog: false
        });

        const wallGeo = new THREE.BoxGeometry(1, wallH, wallThick);
        const capGeo = new THREE.BoxGeometry(1, capH, capThick);
        const wallInst = new THREE.InstancedMesh(wallGeo, plasterMat, segs.length);
        const capInst = new THREE.InstancedMesh(capGeo, copingMat, segs.length);
        wallInst.name = 'CompoundWallBodies';
        capInst.name = 'CompoundWallCaps';
        wallInst.receiveShadow = true;
        wallInst.castShadow = false;
        capInst.receiveShadow = true;
        capInst.castShadow = false;

        // Deduplicate pillar endpoints spatially (tolerance ~0.45m) so T/X junctions share a crisp pier
        const pillarMap = new Map();
        const registerPillar = (px, pz) => {
            const key = `${Math.round(px * 2)}:${Math.round(pz * 2)}`;
            if (!pillarMap.has(key)) pillarMap.set(key, [px, pz]);
        };

        const dummyMat = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const pos = new THREE.Vector3();
        const scl = new THREE.Vector3();

        segs.forEach(([x0, z0, x1, z1], idx) => {
            const dx = x1 - x0;
            const dz = z1 - z0;
            const len = Math.hypot(dx, dz);
            const yaw = Math.atan2(-dz, dx);
            const mx = (x0 + x1) / 2;
            const mz = (z0 + z1) / 2;

            q.setFromAxisAngle(_yAxis, yaw);
            pos.set(mx, 0.03 + wallH / 2, mz);
            scl.set(len, 1, 1);
            dummyMat.compose(pos, q, scl);
            wallInst.setMatrixAt(idx, dummyMat);

            pos.set(mx, 0.03 + wallH + capH / 2, mz);
            scl.set(len + 0.04, 1, 1);
            dummyMat.compose(pos, q, scl);
            capInst.setMatrixAt(idx, dummyMat);

            registerPillar(x0, z0);
            registerPillar(x1, z1);
        });
        wallInst.instanceMatrix.needsUpdate = true;
        capInst.instanceMatrix.needsUpdate = true;
        wallGroup.add(wallInst, capInst);

        const pillars = Array.from(pillarMap.values());
        if (pillars.length) {
            const pGeo = new THREE.BoxGeometry(pillarW, pillarH, pillarW);
            const pcGeo = new THREE.BoxGeometry(pillarCapW, 0.07, pillarCapW);
            const pInst = new THREE.InstancedMesh(pGeo, plasterMat, pillars.length);
            const pcInst = new THREE.InstancedMesh(pcGeo, copingMat, pillars.length);
            pInst.name = 'CompoundWallPillars';
            pcInst.name = 'CompoundWallPillarCaps';
            pInst.receiveShadow = true;
            pcInst.receiveShadow = true;
            q.identity();
            scl.set(1, 1, 1);
            pillars.forEach(([px, pz], i) => {
                pos.set(px, 0.03 + pillarH / 2, pz);
                dummyMat.compose(pos, q, scl);
                pInst.setMatrixAt(i, dummyMat);

                pos.set(px, 0.03 + pillarH + 0.035, pz);
                dummyMat.compose(pos, q, scl);
                pcInst.setMatrixAt(i, dummyMat);
            });
            pInst.instanceMatrix.needsUpdate = true;
            pcInst.instanceMatrix.needsUpdate = true;
            wallGroup.add(pInst, pcInst);
        }
    }

    /**
     * Build a high-end architectural perimeter compound wall around the entire layout boundary
     * (open cleanly across the East Entrance Arch). Uses only 7 GPU InstancedMesh draw calls:
     * dark granite plinth, warm sandstone panels, recessed dark-bronze reveal band, charcoal coping,
     * spaced masonry piers with pier caps, and warm pillar-top lanterns synced to Day/Sunset/Night.
     */
    function setupLayoutPerimeterWall() {
        const runs = window.AVATAR3_PERIMETER_WALL;
        if (!layoutWorldGroup || !Array.isArray(runs) || !runs.length) return;
        const old = layoutWorldGroup.getObjectByName('LayoutPerimeterWall');
        if (old) layoutWorldGroup.remove(old);

        const group = new THREE.Group();
        group.name = 'LayoutPerimeterWall';
        layoutWorldGroup.add(group);

        const toLin = hex => {
            const c = new THREE.Color(hex);
            if (THREE.sRGBEncoding && c.convertSRGBToLinear) c.convertSRGBToLinear();
            return c;
        };

        const { sandstoneAshlarTex, sandstoneNormal, sandstoneRough, graniteTex, graniteNormal, graniteRough } = getArchitecturalTextures();
        const graniteMat = new THREE.MeshStandardMaterial({
            map: graniteTex, normalMap: graniteNormal, normalScale: new THREE.Vector2(0.80, 0.80),
            roughnessMap: graniteRough, roughness: graniteRough ? 1.0 : 0.86,
            color: toLin(0x4a5360), metalness: 0.08, envMapIntensity: 0.34, fog: false
        });
        const stoneWallMat = new THREE.MeshStandardMaterial({
            map: sandstoneAshlarTex, normalMap: sandstoneNormal, normalScale: new THREE.Vector2(1.05, 1.05),
            roughnessMap: sandstoneRough, roughness: sandstoneRough ? 1.0 : 0.88,
            color: toLin(0xd9ceb8), metalness: 0.0, envMapIntensity: 0.30, fog: false
        });
        const bronzeBandMat = new THREE.MeshStandardMaterial({
            color: toLin(0x3a2d21), roughness: 0.42, metalness: 0.52, envMapIntensity: 0.65, fog: false
        });
        const copingMat = new THREE.MeshStandardMaterial({
            map: graniteTex, normalMap: graniteNormal, normalScale: new THREE.Vector2(0.80, 0.80),
            roughnessMap: graniteRough, roughness: graniteRough ? 1.0 : 0.82,
            color: toLin(0x323b47), metalness: 0.08, envMapIntensity: 0.34, fog: false
        });
        const pierLanternMat = new THREE.MeshStandardMaterial({
            color: 0xfff7dc, emissive: 0xffdf9e, emissiveIntensity: 0.15, roughness: 0.22, fog: false
        });
        streetLightEmissiveMaterials.push(pierLanternMat);

        const plinthH = 0.22, panelH = 0.68, bandH = 0.08, capH = 0.08;
        const plinthY = 0.02 + plinthH / 2;
        const panelY = 0.02 + plinthH + panelH / 2;
        const bandY = 0.02 + plinthH + panelH - 0.14;
        const capY = 0.02 + plinthH + panelH + capH / 2;

        const plinthInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, plinthH, 0.22), graniteMat, runs.length);
        const panelInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, panelH, 0.14), stoneWallMat, runs.length);
        const bandInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, bandH, 0.17), bronzeBandMat, runs.length);
        const capInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, capH, 0.24), copingMat, runs.length);
        plinthInst.name = 'PerimeterGranitePlinth';
        panelInst.name = 'PerimeterWallPanels';
        bandInst.name = 'PerimeterBronzeBand';
        capInst.name = 'PerimeterCopingCaps';

        const pierMap = new Map();
        const addPier = (px, pz) => {
            const key = `${Math.round(px * 1.5)}:${Math.round(pz * 1.5)}`;
            if (!pierMap.has(key)) pierMap.set(key, [px, pz]);
        };

        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const p = new THREE.Vector3();
        const s = new THREE.Vector3();

        runs.forEach(([x0, z0, x1, z1], idx) => {
            const dx = x1 - x0, dz = z1 - z0;
            const len = Math.hypot(dx, dz);
            const yaw = Math.atan2(-dz, dx);
            const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
            q.setFromAxisAngle(_yAxis, yaw);

            p.set(mx, plinthY, mz); s.set(len + 0.12, 1, 1); m.compose(p, q, s); plinthInst.setMatrixAt(idx, m);
            p.set(mx, panelY, mz);  s.set(len + 0.04, 1, 1); m.compose(p, q, s); panelInst.setMatrixAt(idx, m);
            p.set(mx, bandY, mz);   s.set(len + 0.05, 1, 1); m.compose(p, q, s); bandInst.setMatrixAt(idx, m);
            p.set(mx, capY, mz);    s.set(len + 0.14, 1, 1); m.compose(p, q, s); capInst.setMatrixAt(idx, m);

            const nPiers = Math.max(1, Math.round(len / 7.0));
            for (let i = 0; i <= nPiers; i++) {
                const t = i / nPiers;
                addPier(x0 + dx * t, z0 + dz * t);
            }
        });
        [plinthInst, panelInst, bandInst, capInst].forEach(inst => {
            inst.receiveShadow = true;
            inst.castShadow = false;
            inst.instanceMatrix.needsUpdate = true;
            group.add(inst);
        });

        const piers = Array.from(pierMap.values());
        if (piers.length) {
            const pierH = 1.14;
            const pierInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, pierH, 0.34), stoneWallMat, piers.length);
            const pierBaseInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.40, 0.24, 0.40), graniteMat, piers.length);
            const pierCapInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.09, 0.42), copingMat, piers.length);
            const lanternInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.09, 0.18, 8), pierLanternMat, piers.length);
            pierInst.name = 'PerimeterPiers';
            pierBaseInst.name = 'PerimeterPierBases';
            pierCapInst.name = 'PerimeterPierCaps';
            lanternInst.name = 'PerimeterPierLanterns';

            q.identity();
            s.set(1, 1, 1);
            piers.forEach(([px, pz], i) => {
                p.set(px, 0.02 + pierH / 2, pz);            m.compose(p, q, s); pierInst.setMatrixAt(i, m);
                p.set(px, 0.02 + 0.12, pz);                 m.compose(p, q, s); pierBaseInst.setMatrixAt(i, m);
                p.set(px, 0.02 + pierH + 0.045, pz);        m.compose(p, q, s); pierCapInst.setMatrixAt(i, m);
                p.set(px, 0.02 + pierH + 0.18, pz);         m.compose(p, q, s); lanternInst.setMatrixAt(i, m);
            });
            [pierInst, pierBaseInst, pierCapInst, lanternInst].forEach(inst => {
                inst.receiveShadow = true;
                inst.castShadow = false;
                inst.instanceMatrix.needsUpdate = true;
                group.add(inst);
            });
        }
    }

    /**
     * Build lush 3D trees across parks and boulevard
     */
    function setupDownloadedRoads() {
        if (!THREE.GLTFLoader || !window.AVATAR3_ROADS_B64) return;
        const bytes = Uint8Array.from(atob(window.AVATAR3_ROADS_B64), c => c.charCodeAt(0));
        new THREE.GLTFLoader().parse(bytes.buffer, '', gltf => {
            const roadRoot = gltf.scene;
            roadRoot.name = 'DownloadedModularRoads';
            roadRoot.position.y = 0.052;
            const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;
            roadRoot.traverse(obj => {
                if (!obj.isMesh) return;
                obj.castShadow = false;
                obj.receiveShadow = true;
                obj.renderOrder = 12;
                obj.userData = { isRoad: true };
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                mats.forEach(mat => {
                    if (!mat) return;
                    mat.fog = false;
                    mat.polygonOffset = true;
                    if (mat.name === 'decal1') {
                        mat.polygonOffsetFactor = -4;
                        mat.polygonOffsetUnits = -8;
                        mat.color.setHex(0xffffff);
                        mat.roughness = 0.58;
                        mat.metalness = 0.0;
                        mat.envMapIntensity = 0.30;
                        if (mat.map && mat.map.image) {
                            const pbr = derivePBRMaps(mat.map.image, { maxSize: 512, normalStrength: 1.6, minRough: 0.54, maxRough: 0.82 });
                            if (pbr.normalMap) { mat.normalMap = pbr.normalMap; mat.normalScale = new THREE.Vector2(0.45, 0.45); }
                        }
                    } else if (mat.name === 'grass') {
                        mat.polygonOffsetFactor = -3;
                        mat.polygonOffsetUnits = -6;
                        mat.color.setHex(0xbac4b4);
                        if (THREE.sRGBEncoding && mat.color.convertSRGBToLinear) mat.color.convertSRGBToLinear();
                        mat.metalness = 0.0;
                        mat.envMapIntensity = 0.16;
                        if (mat.map && mat.map.image) {
                            const pbr = derivePBRMaps(mat.map.image, { maxSize: 512, normalStrength: 2.9, minRough: 0.82, maxRough: 0.98 });
                            if (pbr.normalMap) { mat.normalMap = pbr.normalMap; mat.normalScale = new THREE.Vector2(1.0, 1.0); }
                            if (pbr.roughnessMap) { mat.roughnessMap = pbr.roughnessMap; mat.roughness = 1.0; }
                        }
                    } else if (mat.name === 'material') {
                        mat.polygonOffsetFactor = -3;
                        mat.polygonOffsetUnits = -6;
                        mat.color.setHex(0xffffff);
                        mat.metalness = 0.0;
                        mat.envMapIntensity = 0.34;
                        if (mat.map && mat.map.image) {
                            const pbr = derivePBRMaps(mat.map.image, { maxSize: 512, normalStrength: 3.1, minRough: 0.60, maxRough: 0.95 });
                            if (pbr.normalMap) { mat.normalMap = pbr.normalMap; mat.normalScale = new THREE.Vector2(1.05, 1.05); }
                            if (pbr.roughnessMap) { mat.roughnessMap = pbr.roughnessMap; mat.roughness = 1.0; }
                        }
                    } else if (mat.name === 'bord') {
                        mat.polygonOffsetFactor = -2;
                        mat.polygonOffsetUnits = -4;
                        mat.color.setHex(0xffffff);
                        mat.metalness = 0.0;
                        mat.envMapIntensity = 0.34;
                        if (mat.map && mat.map.image) {
                            const pbr = derivePBRMaps(mat.map.image, { maxSize: 512, normalStrength: 2.9, minRough: 0.58, maxRough: 0.94 });
                            if (pbr.normalMap) { mat.normalMap = pbr.normalMap; mat.normalScale = new THREE.Vector2(1.05, 1.05); }
                            if (pbr.roughnessMap) { mat.roughnessMap = pbr.roughnessMap; mat.roughness = 1.0; }
                        }
                    } else if (mat.name === 'RoadClear') {
                        mat.polygonOffsetFactor = -2;
                        mat.polygonOffsetUnits = -4;
                        mat.color.setHex(0xffffff);
                        mat.metalness = 0.06;
                        mat.envMapIntensity = 0.72;
                        if (mat.map && mat.map.image) {
                            const pbr = derivePBRMaps(mat.map.image, { maxSize: 512, normalStrength: 3.0, minRough: 0.44, maxRough: 0.90 });
                            if (pbr.normalMap) { mat.normalMap = pbr.normalMap; mat.normalScale = new THREE.Vector2(1.05, 1.05); }
                            if (pbr.roughnessMap) { mat.roughnessMap = pbr.roughnessMap; mat.roughness = 1.0; }
                        }
                    } else {
                        mat.polygonOffsetFactor = -1;
                        mat.polygonOffsetUnits = -2;
                        if (mat.name === 'Road') {
                            mat.color.setHex(0xffffff);
                            mat.metalness = 0.06;
                            mat.envMapIntensity = 0.72;
                            if (mat.map && mat.map.image) {
                                const pbr = derivePBRMaps(mat.map.image, { maxSize: 512, normalStrength: 3.0, minRough: 0.44, maxRough: 0.90 });
                                if (pbr.normalMap) { mat.normalMap = pbr.normalMap; mat.normalScale = new THREE.Vector2(1.05, 1.05); }
                                if (pbr.roughnessMap) { mat.roughnessMap = pbr.roughnessMap; mat.roughness = 1.0; }
                            }
                        }
                    }
                    if (mat.map) {
                        mat.map.wrapS = THREE.RepeatWrapping;
                        mat.map.wrapT = THREE.RepeatWrapping;
                        mat.map.minFilter = THREE.LinearMipmapLinearFilter;
                        mat.map.magFilter = THREE.LinearFilter;
                        mat.map.generateMipmaps = true;
                        mat.map.anisotropy = Math.min(16, maxAniso);
                        mat.map.needsUpdate = true;
                    }
                });
            });
            layoutWorldGroup.add(roadRoot);
            if (renderer) renderer.shadowMap.needsUpdate = true;
        }, error => console.error('Cut-to-cut roads could not load:', error));
    }

    /**
     * Add subtle GPU-instanced cat-eye reflective road studs along straight avenue centerlines
     * and the Diagonal Entrance Boulevard (strictly clear of junctions & crosswalks, zero dividers).
     */
    function setupRoadDetails() {
        if (!layoutWorldGroup) return;
        const old = layoutWorldGroup.getObjectByName('RoadCatEyeStuds');
        if (old) layoutWorldGroup.remove(old);

        const VX = { V0: -73.60, V1: -57.65, V2: -41.95, V3: -25.95, V4: -10.00, V5: 5.90, V6: 23.10, V7: 41.10 };
        const HZ = { H1: -36.25, H2: 18.45 };
        const JARM = 4.30 * (4.40 / 4.60);
        const DIAG_JARM = 4.30 * (5.15 / 4.60);
        const diagYaw = Math.atan2(24.71, 48.0);
        const ux = Math.cos(diagYaw), uz = -Math.sin(diagYaw);
        const DIAG_CX = 72.10, DIAG_CZ = 3.54;
        const diagPt = xVal => [xVal, 18.01 - 0.5148 * (xVal - 44.0)];

        const segments = [
            // N-S avenues
            [VX.V0, -56.2, VX.V0, HZ.H1 - JARM],
            [VX.V1, -56.2, VX.V1, HZ.H1 - JARM],
            [VX.V1, HZ.H1 + JARM, VX.V1, HZ.H2 - JARM],
            [VX.V2, -56.2, VX.V2, HZ.H1 - JARM],
            [VX.V2, HZ.H1 + JARM, VX.V2, HZ.H2 - JARM],
            [VX.V2, HZ.H2 + JARM, VX.V2, 44.4],
            [VX.V3, -31.8, VX.V3, HZ.H2 - JARM],
            [VX.V3, HZ.H2 + JARM, VX.V3, 52.6],
            [VX.V4, -29.4, VX.V4, HZ.H2 - JARM],
            [VX.V4, HZ.H2 + JARM, VX.V4, 55.8],
            [VX.V5, -29.4, VX.V5, HZ.H2 - JARM],
            [VX.V5, HZ.H2 + JARM, VX.V5, 54.2],
            [VX.V6, -29.4, VX.V6, HZ.H2 - JARM],
            [VX.V6, HZ.H2 + JARM, VX.V6, 49.6],
            [VX.V7, -29.6, VX.V7, HZ.H2 - JARM],
            [VX.V7, HZ.H2 + JARM, VX.V7, 44.8],
            // E-W avenues
            [-78.8, HZ.H1, VX.V0 - JARM, HZ.H1],
            [VX.V0 + JARM, HZ.H1, VX.V1 - JARM, HZ.H1],
            [VX.V1 + JARM, HZ.H1, VX.V2 - JARM, HZ.H1],
            [VX.V2 + JARM, HZ.H1, -30.4, HZ.H1],
            [VX.V1 + JARM, HZ.H2, VX.V2 - JARM, HZ.H2],
            [VX.V2 + JARM, HZ.H2, VX.V3 - JARM, HZ.H2],
            [VX.V3 + JARM, HZ.H2, VX.V4 - JARM, HZ.H2],
            [VX.V4 + JARM, HZ.H2, VX.V5 - JARM, HZ.H2],
            [VX.V5 + JARM, HZ.H2, VX.V6 - JARM, HZ.H2],
            [VX.V6 + JARM, HZ.H2, VX.V7 - JARM, HZ.H2],
            // Diagonal East Entrance Boulevard
            [...diagPt(45.8), DIAG_CX - ux * DIAG_JARM, DIAG_CZ - uz * DIAG_JARM],
            [DIAG_CX + ux * DIAG_JARM, DIAG_CZ + uz * DIAG_JARM, ...diagPt(89.6)]
        ];

        const studs = [];
        const spacing = 5.4;
        segments.forEach(([x0, z0, x1, z1]) => {
            const dx = x1 - x0, dz = z1 - z0;
            const len = Math.hypot(dx, dz);
            if (len < 3.6) return;
            const yaw = Math.atan2(-dz, dx);
            const margin = 1.6;
            const usable = len - margin * 2;
            const count = Math.max(1, Math.floor(usable / spacing) + 1);
            const step = count === 1 ? 0 : usable / (count - 1);
            for (let i = 0; i < count; i++) {
                const d = count === 1 ? len * 0.5 : margin + i * step;
                const t = d / len;
                studs.push({ x: x0 + dx * t, z: z0 + dz * t, yaw });
            }
        });
        if (!studs.length) return;

        const grp = new THREE.Group();
        grp.name = 'RoadCatEyeStuds';
        const baseGeo = new THREE.BoxGeometry(0.14, 0.022, 0.16);
        const lensGeo = new THREE.BoxGeometry(0.11, 0.014, 0.06);
        const baseMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.55, metalness: 0.45, fog: false });
        const lensMat = new THREE.MeshStandardMaterial({
            color: 0xfff8dc, emissive: 0xffdf9e, emissiveIntensity: 0.15, roughness: 0.25, metalness: 0.15, fog: false
        });
        streetLightEmissiveMaterials.push(lensMat);

        const baseInst = new THREE.InstancedMesh(baseGeo, baseMat, studs.length);
        const lensInst = new THREE.InstancedMesh(lensGeo, lensMat, studs.length);
        baseInst.name = 'CatEyeBases';
        lensInst.name = 'CatEyeLenses';
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const p = new THREE.Vector3();
        const scl = new THREE.Vector3(1, 1, 1);
        studs.forEach((s, i) => {
            q.setFromAxisAngle(_yAxis, s.yaw);
            p.set(s.x, 0.062, s.z);
            m.compose(p, q, scl);
            baseInst.setMatrixAt(i, m);
            p.set(s.x, 0.072, s.z);
            m.compose(p, q, scl);
            lensInst.setMatrixAt(i, m);
        });
        baseInst.instanceMatrix.needsUpdate = true;
        lensInst.instanceMatrix.needsUpdate = true;
        grp.add(baseInst, lensInst);
        layoutWorldGroup.add(grp);
    }

    /**
     * Add flush GPU-instanced interlocking stone paver driveway/entry aprons tying
     * every residential villa seamlessly into its adjacent concrete road footpath.
     */
    function setupVillaDrivewayAprons() {
        if (!layoutWorldGroup) return;
        const old = layoutWorldGroup.getObjectByName('VillaDrivewayAprons');
        if (old) layoutWorldGroup.remove(old);

        const VX = [-73.60, -57.65, -41.95, -25.95, -10.00, 5.90, 23.10, 41.10];
        const ROAD_HALF = 2.20;
        const DIAG_HALF = 2.575;
        const diagYaw = Math.atan2(24.71, 48.0);
        const ux = Math.cos(diagYaw), uz = -Math.sin(diagYaw);

        const items = [];
        Object.entries(plotGroups).forEach(([plotNo, grp]) => {
            if (!grp || !grp.position) return;
            const nPlot = Number(plotNo);
            const px = grp.position.x, pz = grp.position.z;
            const detail = getPlotDetails(plotNo);
            let uxOut = 0, uzOut = 0, distCenter = Infinity, halfRoad = ROAD_HALF, width = 1.68;

            if (nPlot === 6) return; // Plot 6 Clubhouse has its own bespoke charcoal paver entrance walkway
            if (nPlot >= 1 && nPlot <= 5) {
                const proj = (px - 44.0) * ux + (pz - 18.01) * uz;
                const cx = 44.0 + proj * ux;
                const cz = 18.01 + proj * uz;
                const dx = cx - px, dz = cz - pz;
                distCenter = Math.hypot(dx, dz);
                if (distCenter < 2.8) return;
                uxOut = dx / distCenter;
                uzOut = dz / distCenter;
                halfRoad = DIAG_HALF;
                width = nPlot === 1 ? 1.72 : (nPlot === 6 ? 2.40 : 1.48);
            } else {
                const yaw = roadFacingYaw(grp, detail);
                const dirX = Math.sin(yaw);
                let bestRx = null, bestDist = Infinity;
                VX.forEach(rx => {
                    const delta = rx - px;
                    if (delta * dirX > 0 && Math.abs(delta) < bestDist) {
                        bestDist = Math.abs(delta);
                        bestRx = rx;
                    }
                });
                if (bestRx === null) {
                    VX.forEach(rx => {
                        const d = Math.abs(rx - px);
                        if (d < bestDist) { bestDist = d; bestRx = rx; }
                    });
                }
                if (bestRx === null || bestDist > 10.5) return;
                uxOut = bestRx >= px ? 1 : -1;
                uzOut = 0;
                distCenter = bestDist;
            }

            const outerD = distCenter - (halfRoad - 0.06);
            const apronLen = Math.min(2.35, Math.max(0.82, outerD - 1.55));
            const midD = outerD - apronLen * 0.5;
            if (midD <= 0.4) return;
            items.push({
                x: px + uxOut * midD,
                z: pz + uzOut * midD,
                len: apronLen,
                width,
                yaw: Math.atan2(-uzOut, uxOut)
            });
        });
        if (!items.length) return;

        const { paverTex, paverNormal, paverRough } = getParkTextures();
        const apronTex = paverTex.clone(); apronTex.repeat.set(3.2, 2.4); apronTex.needsUpdate = true;
        const apronNorm = paverNormal ? paverNormal.clone() : null;
        if (apronNorm) { apronNorm.repeat.set(3.2, 2.4); apronNorm.needsUpdate = true; }
        const apronRough = paverRough ? paverRough.clone() : null;
        if (apronRough) { apronRough.repeat.set(3.2, 2.4); apronRough.needsUpdate = true; }
        const kerbColor = new THREE.Color(0x9b9588);
        const stoneColor = new THREE.Color(0xe6dfd3);
        if (THREE.sRGBEncoding && kerbColor.convertSRGBToLinear) {
            kerbColor.convertSRGBToLinear();
            stoneColor.convertSRGBToLinear();
        }
        const kerbMat = new THREE.MeshStandardMaterial({
            color: kerbColor, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.25,
            fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6
        });
        const stoneMat = new THREE.MeshStandardMaterial({
            map: apronTex, normalMap: apronNorm, normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap: apronRough, roughness: apronRough ? 1.0 : 0.86,
            color: stoneColor, metalness: 0.0, envMapIntensity: 0.30,
            fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
        });

        const grp = new THREE.Group();
        grp.name = 'VillaDrivewayAprons';
        grp.visible = !isLayoutOnly;

        const geo = new THREE.PlaneGeometry(1, 1);
        geo.rotateX(-Math.PI / 2);
        const kerbInst = new THREE.InstancedMesh(geo, kerbMat, items.length);
        const stoneInst = new THREE.InstancedMesh(geo, stoneMat, items.length);
        kerbInst.name = 'VillaApronKerbs';
        stoneInst.name = 'VillaApronPavers';
        kerbInst.receiveShadow = true;
        stoneInst.receiveShadow = true;
        kerbInst.renderOrder = 11;
        stoneInst.renderOrder = 11;

        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const p = new THREE.Vector3();
        const scl = new THREE.Vector3();
        items.forEach((it, i) => {
            q.setFromAxisAngle(_yAxis, it.yaw);
            p.set(it.x, 0.041, it.z);
            scl.set(it.len + 0.14, 1, it.width + 0.22);
            m.compose(p, q, scl);
            kerbInst.setMatrixAt(i, m);

            p.set(it.x, 0.044, it.z);
            scl.set(it.len, 1, it.width);
            m.compose(p, q, scl);
            stoneInst.setMatrixAt(i, m);
        });
        kerbInst.instanceMatrix.needsUpdate = true;
        stoneInst.instanceMatrix.needsUpdate = true;
        grp.add(kerbInst, stoneInst);
        layoutWorldGroup.add(grp);
        villaApronsGroup = grp;
    }

    function createParkTextures() {
        const maxAniso = Math.min(16, renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
        // 1. Natural travertine/sandstone interlocking ashlar paver texture with mineral grain (1024px)
        const paverCvs = document.createElement('canvas');
        paverCvs.width = 1024; paverCvs.height = 1024;
        const pctx = paverCvs.getContext('2d');
        pctx.fillStyle = '#8b8374';
        pctx.fillRect(0, 0, 1024, 1024);
        const tones = ['#d7cdbb', '#cdc1ad', '#ddd5c5', '#c5b8a3', '#d2c6b3'];
        const rows = 8, rh = 1024 / rows;
        for (let r = 0; r < rows; r++) {
            const cols = 4, cw = 1024 / cols;
            const offset = (r % 2) * (cw / 2);
            for (let c = -1; c <= cols; c++) {
                const x = c * cw + offset;
                const y = r * rh;
                pctx.fillStyle = tones[(r * 5 + c + 8) % tones.length];
                pctx.fillRect(x + 6, y + 6, cw - 12, rh - 12);
                pctx.fillStyle = 'rgba(255,250,240,0.24)';
                pctx.fillRect(x + 6, y + 6, cw - 12, 6);
                pctx.fillRect(x + 6, y + 6, 6, rh - 12);
                pctx.fillStyle = 'rgba(72,60,44,0.20)';
                pctx.fillRect(x + 6, y + rh - 12, cw - 12, 6);
                pctx.fillRect(x + cw - 12, y + 6, 6, rh - 12);
            }
        }
        for (let i = 0; i < 14000; i++) {
            const px = (i * 131 + (i % 13) * 53) % 1024;
            const py = (i * 251 + (i % 17) * 37) % 1024;
            pctx.fillStyle = i % 2 ? 'rgba(255,248,236,0.10)' : 'rgba(65,54,38,0.09)';
            pctx.fillRect(px, py, 2 + (i % 2), 2);
        }
        const paverTex = new THREE.CanvasTexture(paverCvs);
        paverTex.wrapS = THREE.RepeatWrapping;
        paverTex.wrapT = THREE.RepeatWrapping;
        paverTex.repeat.set(2, 2);
        paverTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) paverTex.encoding = THREE.sRGBEncoding;

        // 2. EPDM speckled playground safety rubber texture (512px)
        const epdmCvs = document.createElement('canvas');
        epdmCvs.width = 512; epdmCvs.height = 512;
        const ectx = epdmCvs.getContext('2d');
        ectx.fillStyle = '#c8734d';
        ectx.fillRect(0, 0, 512, 512);
        const flecks = ['#a85536', '#e09a72', '#f1d3b5', '#8c3f28', '#d97706', '#7c2d12'];
        for (let i = 0; i < 4800; i++) {
            const fx = (i * 137 + (i % 7) * 31) % 512;
            const fy = (i * 257 + (i % 11) * 23) % 512;
            ectx.fillStyle = flecks[i % flecks.length];
            ectx.fillRect(fx, fy, (i % 3 === 0) ? 4 : 2, (i % 2 === 0) ? 4 : 2);
        }
        const epdmTex = new THREE.CanvasTexture(epdmCvs);
        epdmTex.wrapS = THREE.RepeatWrapping;
        epdmTex.wrapT = THREE.RepeatWrapping;
        epdmTex.repeat.set(2, 2);
        epdmTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) epdmTex.encoding = THREE.sRGBEncoding;

        // 3. Natural rippled deep teal-cerulean pond water texture with subtle caustics (512px)
        const pondCvs = document.createElement('canvas');
        pondCvs.width = 512; pondCvs.height = 512;
        const wctx = pondCvs.getContext('2d');
        const pg = wctx.createRadialGradient(256, 256, 24, 256, 256, 256);
        pg.addColorStop(0.0, '#074e6c');
        pg.addColorStop(0.42, '#0a6c8e');
        pg.addColorStop(0.76, '#148aa8');
        pg.addColorStop(0.94, '#24a2b8');
        pg.addColorStop(1.0, '#0f5e5b');
        wctx.fillStyle = pg;
        wctx.fillRect(0, 0, 512, 512);
        wctx.strokeStyle = 'rgba(210,248,255,0.20)';
        for (let i = 0; i < 42; i++) {
            const ang = i * 2.399;
            const r = 24 + (i * 5.2);
            wctx.lineWidth = (i % 3 === 0) ? 3.2 : 1.8;
            wctx.beginPath();
            wctx.arc(256 + Math.cos(ang) * 8, 256 + Math.sin(ang) * 8, Math.min(238, r), ang, ang + 1.35);
            wctx.stroke();
        }
        const pondTex = new THREE.CanvasTexture(pondCvs);
        pondTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) pondTex.encoding = THREE.sRGBEncoding;

        // 4. Terracotta shingle roof texture for gazebos & play canopies (1024px)
        const roofCvs = document.createElement('canvas');
        roofCvs.width = 1024; roofCvs.height = 1024;
        const rctx = roofCvs.getContext('2d');
        rctx.fillStyle = '#9a3412';
        rctx.fillRect(0, 0, 1024, 1024);
        for (let y = 0; y < 1024; y += 64) {
            rctx.fillStyle = (y / 64) % 2 === 0 ? '#b4451f' : '#a13815';
            rctx.fillRect(0, y, 1024, 54);
            rctx.fillStyle = 'rgba(55,18,6,0.42)';
            rctx.fillRect(0, y + 54, 1024, 10);
            rctx.fillStyle = 'rgba(255,210,175,0.14)';
            rctx.fillRect(0, y + 2, 1024, 4);
            for (let x = ((y / 64) % 2) * 48; x < 1024; x += 96) {
                rctx.fillStyle = 'rgba(55,18,6,0.30)';
                rctx.fillRect(x, y, 5, 54);
            }
        }
        const roofTex = new THREE.CanvasTexture(roofCvs);
        roofTex.wrapS = THREE.RepeatWrapping;
        roofTex.wrapT = THREE.RepeatWrapping;
        roofTex.repeat.set(3, 2);
        roofTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) roofTex.encoding = THREE.sRGBEncoding;

        const paverPBR = derivePBRMaps(paverCvs, { maxSize: 512, normalStrength: 3.3, minRough: 0.52, maxRough: 0.94, repeat: paverTex.repeat });
        const epdmPBR = derivePBRMaps(epdmCvs, { maxSize: 512, normalStrength: 2.4, minRough: 0.78, maxRough: 0.96, repeat: epdmTex.repeat });
        const pondPBR = derivePBRMaps(pondCvs, { maxSize: 512, normalStrength: 2.2, minRough: 0.04, maxRough: 0.12 });
        const roofPBR = derivePBRMaps(roofCvs, { maxSize: 512, normalStrength: 3.5, minRough: 0.54, maxRough: 0.92, repeat: roofTex.repeat });

        return {
            paverTex, paverNormal: paverPBR.normalMap, paverRough: paverPBR.roughnessMap,
            epdmTex, epdmNormal: epdmPBR.normalMap, epdmRough: epdmPBR.roughnessMap,
            pondTex, pondNormal: pondPBR.normalMap,
            roofTex, roofNormal: roofPBR.normalMap, roofRough: roofPBR.roughnessMap
        };
    }

    let _cachedParkTextures = null;
    function getParkTextures() {
        if (!_cachedParkTextures) _cachedParkTextures = createParkTextures();
        return _cachedParkTextures;
    }

    function setupParkLawns() {
        const lawnGroup = new THREE.Group();
        lawnGroup.name = 'ParkGreenLawns';
        layoutWorldGroup.add(lawnGroup);

        const { paverTex, paverNormal, paverRough, epdmTex, epdmNormal, epdmRough, pondTex, pondNormal } = getParkTextures();
        const { timberTex, timberNormal, timberRough, graniteTex, graniteNormal, graniteRough, stuccoTex, stuccoNormal, stuccoRough } = getArchitecturalTextures();
        const maxAniso = Math.min(16, renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
        paverTex.anisotropy = maxAniso;
        epdmTex.anisotropy = maxAniso;

        const kerbMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.88, envMapIntensity: 0.24, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
        const stoneMat = new THREE.MeshStandardMaterial({
            map: paverTex, normalMap: paverNormal, normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap: paverRough, roughness: paverRough ? 1.0 : 0.84,
            color: 0xf4efe6, envMapIntensity: 0.30, fog: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10
        });
        const playKerbMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88, envMapIntensity: 0.22, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
        const playMat = new THREE.MeshStandardMaterial({
            map: epdmTex, normalMap: epdmNormal, normalScale: new THREE.Vector2(0.75, 0.75),
            roughnessMap: epdmRough, roughness: epdmRough ? 1.0 : 0.90,
            color: 0xffffff, envMapIntensity: 0.20, fog: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12
        });
        const sandboxDeckMat = new THREE.MeshStandardMaterial({ color: 0x8d755a, roughness: 0.90, envMapIntensity: 0.18, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
        const pondRimMat = new THREE.MeshStandardMaterial({
            map: graniteTex, normalMap: graniteNormal, normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: graniteRough, roughness: graniteRough ? 1.0 : 0.86,
            color: 0x737b86, envMapIntensity: 0.30, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6
        });
        const pondInnerRimMat = new THREE.MeshStandardMaterial({
            map: stuccoTex, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.65, 0.65),
            roughnessMap: stuccoRough, roughness: stuccoRough ? 1.0 : 0.82,
            color: 0xd0c8b9, envMapIntensity: 0.28, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
        });
        const pondWaterMat = new THREE.MeshStandardMaterial({
            map: pondTex, normalMap: pondNormal, normalScale: new THREE.Vector2(0.50, 0.50),
            color: 0xdff5ff, roughness: 0.06, metalness: 0.18, envMapIntensity: 1.40,
            fog: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10
        });
        const deckWoodTex = timberTex.clone(); deckWoodTex.repeat.set(1.5, 1.0); deckWoodTex.needsUpdate = true;
        const deckWoodNorm = timberNormal ? timberNormal.clone() : null;
        if (deckWoodNorm) { deckWoodNorm.repeat.set(1.5, 1.0); deckWoodNorm.needsUpdate = true; }
        const deckWoodRough = timberRough ? timberRough.clone() : null;
        if (deckWoodRough) { deckWoodRough.repeat.set(1.5, 1.0); deckWoodRough.needsUpdate = true; }
        const timberDeckMat = new THREE.MeshStandardMaterial({
            map: deckWoodTex, normalMap: deckWoodNorm, normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap: deckWoodRough, roughness: deckWoodRough ? 1.0 : 0.74,
            color: 0xe6d4be, envMapIntensity: 0.34, fog: false
        });
        const deckRailMat = new THREE.MeshStandardMaterial({ color: 0x3b2413, roughness: 0.62, envMapIntensity: 0.30, fog: false });

        function addFlatDisc(mat, x, z, radius, y = 0.028, segs = 28) {
            const m = new THREE.Mesh(new THREE.CircleGeometry(radius, segs), mat);
            const propM = metricPropMatrix(new THREE.Vector3(x, y, z), 0, 1);
            m.matrixAutoUpdate = false;
            m.matrix.copy(propM.multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)));
            m.renderOrder = 13;
            m.receiveShadow = true;
            lawnGroup.add(m);
        }

        function addPaverPlaza(x, z, radius) {
            addFlatDisc(kerbMat, x, z, radius + 0.18, 0.020);
            const pMat = stoneMat.clone();
            pMat.map = paverTex.clone();
            pMat.map.needsUpdate = true;
            pMat.map.repeat.set(Math.max(2, radius * 0.9), Math.max(2, radius * 0.9));
            addFlatDisc(pMat, x, z, radius, 0.027);
        }

        function addSafetyPad(x, z, radius, mat = playMat) {
            addFlatDisc(playKerbMat, x, z, radius + 0.16, 0.022);
            addFlatDisc(mat, x, z, radius, 0.029);
        }

        function addPathStrip(x0, z0, x1, z1, width = 1.25) {
            const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
            const yaw = Math.atan2(-dz, dx);
            const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;

            // Dark-slate kerb edge slightly wider & lower
            const kerb = new THREE.Mesh(new THREE.PlaneGeometry(len + 0.24, width + 0.28), kerbMat);
            kerb.position.set(mx, 0.021, mz);
            kerb.rotation.set(-Math.PI / 2, 0, yaw, 'YXZ');
            kerb.renderOrder = 12;
            kerb.receiveShadow = true;
            lawnGroup.add(kerb);

            // Textured stone paver surface scaled proportionally so pavers stay square
            const pMat = stoneMat.clone();
            pMat.map = paverTex.clone();
            pMat.map.needsUpdate = true;
            pMat.map.repeat.set(Math.max(1, len / 2.2), Math.max(1, width / 2.2));
            const top = new THREE.Mesh(new THREE.PlaneGeometry(len, width), pMat);
            top.position.set(mx, 0.026, mz);
            top.rotation.set(-Math.PI / 2, 0, yaw, 'YXZ');
            top.renderOrder = 13;
            top.receiveShadow = true;
            lawnGroup.add(top);
        }

        function addBenchAlcove(x, z, yaw, w = 1.55, d = 0.85) {
            const k = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.22, d + 0.22), kerbMat);
            k.position.set(x, 0.021, z);
            k.rotation.set(-Math.PI / 2, 0, yaw, 'YXZ');
            k.renderOrder = 12;
            k.receiveShadow = true;
            lawnGroup.add(k);
            const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), stoneMat);
            p.position.set(x, 0.027, z);
            p.rotation.set(-Math.PI / 2, 0, yaw, 'YXZ');
            p.renderOrder = 13;
            p.receiveShadow = true;
            lawnGroup.add(p);
        }

        // ── Park-1: Flagship Entrance Welcome Garden (strictly inside perimeter wall) ──
        const diagYaw = Math.atan2(24.71, 48.0);
        addPaverPlaza(84.0, 5.8, 1.85);
        addPathStrip(82.1, 2.0, 84.0, 5.8, 1.15);   // Entrance road walk to gazebo
        addPathStrip(84.0, 5.8, 85.3, 8.8, 1.05);   // South garden spur
        addPathStrip(79.6, 8.0, 84.0, 5.8, 1.05);   // West divider road walk to gazebo
        addPathStrip(84.0, 5.8, 87.4, 4.1, 1.05);   // East seating walk
        addBenchAlcove(80.8, 6.4, -0.45);
        addBenchAlcove(87.0, 3.8, -0.45);
        addBenchAlcove(84.2, 8.9, diagYaw);

        // ── Park-2: Pond Garden & Gazebo (pond shifted east cleanly inside perimeter wall!) ──
        addPaverPlaza(-53.0, 30.2, 1.80);
        addPathStrip(-55.8, 23.4, -53.0, 30.2, 1.15); // Entry from V1 cul-de-sac
        addPathStrip(-53.0, 30.2, -48.6, 26.8, 1.00); // Spur to seesaw pad
        addPathStrip(-53.0, 30.2, -50.2, 35.0, 1.15); // Walk to pond deck
        addPathStrip(-50.2, 35.0, -47.6, 39.8, 0.95); // East bank stroll
        addBenchAlcove(-55.4, 30.8, 0.70);
        addBenchAlcove(-49.4, 32.8, -2.35);
        addBenchAlcove(-47.8, 40.2, -2.35);
        addSafetyPad(-48.6, 26.8, 1.65);
        // Multi-ring pond basin + rippled water (comfortably inside west perimeter wall!)
        addFlatDisc(pondRimMat, -49.6, 37.8, 2.65, 0.021, 32);
        addFlatDisc(pondInnerRimMat, -49.6, 37.8, 2.35, 0.025, 32);
        addFlatDisc(pondWaterMat, -49.6, 37.8, 2.15, 0.031, 32);
        // Small wooden pond viewing deck aligned squarely facing the pond
        const deckGrp = new THREE.Group();
        deckGrp.position.set(-49.8, 0.10, 35.15);
        deckGrp.rotation.y = -0.10;
        const deckPlank = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.12, 1.35), timberDeckMat);
        deckPlank.receiveShadow = true;
        deckPlank.castShadow = true;
        deckGrp.add(deckPlank);
        [-1.02, -0.34, 0.34, 1.02].forEach(px => {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.56, 0.08), deckRailMat);
            post.position.set(px, 0.28, 0.58);
            deckGrp.add(post);
        });
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.06, 0.08), deckRailMat);
        topRail.position.set(0, 0.55, 0.58);
        deckGrp.add(topRail);
        lawnGroup.add(deckGrp);

        // ── Park-3: Main Family Playground (pulled cleanly east inside straight west perimeter wall!) ──
        addPathStrip(-61.4, -31.0, -61.4, 9.2, 1.30); // Main stone promenade
        // Connecting spur paths to every single play station
        addPathStrip(-61.4, -25.8, -65.8, -25.8, 0.95);
        addPathStrip(-61.4, -16.8, -64.0, -16.8, 0.95);
        addPathStrip(-61.4, -9.8, -65.0, -9.8, 0.90);
        addPathStrip(-61.4, -3.5, -63.4, -3.5, 0.95);
        addPathStrip(-61.4, 4.2, -62.4, 4.2, 0.95);
        // Clean paved bench alcoves flanking the promenade (never blocking walkers!)
        [-21.2, -13.2, -6.5, 0.5].forEach(bz => addBenchAlcove(-62.6, bz, Math.PI / 2, 1.50, 0.80));
        // Separate EPDM safety pads with contrasting kerb borders (zero overlaps, inside wall!)
        addSafetyPad(-67.6, -25.8, 2.00);                   // Swing Set
        addSafetyPad(-66.0, -16.8, 2.15);                   // Slide Tower
        addSafetyPad(-66.4, -9.8, 1.38, sandboxDeckMat);    // Sandbox (dedicated pad!)
        addSafetyPad(-65.0, -3.5, 1.62);                    // Seesaw
        addSafetyPad(-63.8, 4.2, 1.52);                     // Merry-Go-Round

        // ── Park-4: NW Pocket Playground ──
        addPaverPlaza(-80.4, -49.2, 1.45);
        addPathStrip(-77.2, -49.2, -80.4, -49.2, 1.10);
        addPathStrip(-80.4, -49.2, -83.4, -52.5, 0.90);
        addPathStrip(-80.4, -49.2, -80.2, -44.8, 0.90);
        addBenchAlcove(-77.8, -51.6, -Math.PI / 2, 1.55, 0.85);
        addBenchAlcove(-77.8, -46.8, -Math.PI / 2, 1.55, 0.85);
        addSafetyPad(-83.4, -52.5, 1.88);
        addSafetyPad(-80.2, -44.8, 1.70);
    }

    function addParkPolishingProps(parent) {
        const polish = new THREE.Group();
        polish.name = 'ParkPolishingDetails';
        parent.add(polish);

        // Shared materials & geometries (GPU-instanced for 60fps across mobile/tablet/PC!)
        const { foliageTex, foliageNormal, foliageRough, mulchTex, mulchNormal, mulchRough, boulderTex, boulderNormal, boulderRough, stuccoTex, stuccoNormal, stuccoRough } = getArchitecturalTextures();
        const mulchGeo = new THREE.CircleGeometry(1.0, 14);
        const mulchMat = new THREE.MeshStandardMaterial({
            map: mulchTex, normalMap: mulchNormal, normalScale: new THREE.Vector2(1.0, 1.0),
            roughnessMap: mulchRough, roughness: mulchRough ? 1.0 : 0.96,
            color: 0xffffff, metalness: 0.0, envMapIntensity: 0.14,
            fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6
        });
        const hedgeGeo = new THREE.DodecahedronGeometry(0.28, 1);
        const hedgeMat = new THREE.MeshStandardMaterial({
            map: foliageTex, normalMap: foliageNormal, normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: foliageRough, roughness: foliageRough ? 1.0 : 0.92,
            color: 0xffffff, metalness: 0.0, envMapIntensity: 0.20, fog: false
        });
        const flowerGeo = new THREE.DodecahedronGeometry(0.085, 0);
        const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.0, envMapIntensity: 0.24, fog: false });
        const rockGeo = new THREE.DodecahedronGeometry(0.36, 0);
        const rockMat = new THREE.MeshStandardMaterial({
            map: boulderTex, normalMap: boulderNormal, normalScale: new THREE.Vector2(1.1, 1.1),
            roughnessMap: boulderRough, roughness: boulderRough ? 1.0 : 0.92,
            color: 0xbcbeb9, metalness: 0.0, envMapIntensity: 0.26, fog: false
        });
        const lilyGeo = new THREE.CircleGeometry(0.22, 12);
        const lilyColor = new THREE.Color(0x1f6b3a);
        if (THREE.sRGBEncoding && lilyColor.convertSRGBToLinear) lilyColor.convertSRGBToLinear();
        const lilyMat = new THREE.MeshLambertMaterial({
            color: lilyColor, side: THREE.DoubleSide, fog: false,
            polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16
        });
        const lotusGeo = new THREE.ConeGeometry(0.075, 0.095, 6);
        const lotusMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, envMapIntensity: 0.28, fog: false });
        // Sleek 0.90m real-world bollard height under calibration.scale = 1.94
        const bollardPostGeo = new THREE.CylinderGeometry(0.036, 0.046, 0.36, 8);
        const bollardPostMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.42, metalness: 0.68, envMapIntensity: 0.65, fog: false });
        const bollardGlowGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.10, 8);
        const bollardGlowMat = new THREE.MeshStandardMaterial({
            color: 0xfff7dc, emissive: 0xffdf9e, emissiveIntensity: 0.15, roughness: 0.25, fog: false
        });
        streetLightEmissiveMaterials.push(bollardGlowMat);

        const mulchItems = [];
        const hedgeItems = [];
        const flowerItems = [];
        const rockItems = [];
        const lilyItems = [];
        const lotusItems = [];
        const bollardItems = [];

        const flowerPalette = [0xd6336c, 0xe89b19, 0xdd5696, 0xdf6b24, 0xcf3838];
        const hedgePalette = [0x3b6e3f, 0x467a44, 0x2f5a34, 0x51834b];

        const addShrubCluster = (cx, cz, count, spread, withFlowers = true) => {
            const effSpread = spread * 0.72;
            // Ground every shrub cluster cleanly in a textured bark-mulch soil bed!
            mulchItems.push({ x: cx, z: cz, r: effSpread + 0.36 });
            for (let i = 0; i < count; i++) {
                const a = (i / count) * Math.PI * 2 + (cx + cz) * 0.17;
                const r = count === 1 ? 0 : effSpread * (0.48 + (i % 2) * 0.44);
                const x = cx + Math.cos(a) * r;
                const z = cz + Math.sin(a) * r;
                const s = 0.76 + ((i * 37) % 10) * 0.045;
                // Primary flattened organic botanical lobe
                hedgeItems.push({ x, z, sx: s * 1.24, sy: s * 0.62, sz: s * 1.08, yaw: a, color: hedgePalette[i % hedgePalette.length] });
                // Secondary offset sub-lobe breaks spherical symmetry for natural shrub silhouette
                const ox = Math.cos(a + 1.4) * 0.14 * s;
                const oz = Math.sin(a + 1.4) * 0.14 * s;
                hedgeItems.push({
                    x: x + ox, z: z + oz,
                    sx: s * 0.82, sy: s * 0.74, sz: s * 0.78,
                    yaw: a + 0.9,
                    color: hedgePalette[(i + 1) % hedgePalette.length]
                });
                if (withFlowers && (i % 2 === 0 || count <= 3)) {
                    const fc = flowerPalette[(Math.abs(Math.round(cx + cz)) + i) % flowerPalette.length];
                    flowerItems.push({
                        x: x + Math.cos(a + 0.4) * 0.11,
                        y: 0.15 * s + 0.09,
                        z: z + Math.sin(a + 0.4) * 0.11,
                        s: 0.85 + (i % 3) * 0.18,
                        color: fc
                    });
                    flowerItems.push({
                        x: x + Math.cos(a + 2.1) * 0.14,
                        y: 0.13 * s + 0.07,
                        z: z + Math.sin(a + 2.1) * 0.14,
                        s: 0.68 + ((i + 1) % 3) * 0.15,
                        color: fc
                    });
                }
            }
        };

        // ── Park-1: Lush Welcome Garden borders around the cross-axis gazebo plaza ──
        [[81.8, 3.6], [85.8, 2.4], [86.0, 7.8], [82.0, 8.6]].forEach(([x, z]) => addShrubCluster(x, z, 5, 0.65, true));
        [[82.9, 3.0], [81.5, 4.0], [80.5, 7.4], [86.5, 5.0]].forEach(([x, z]) => bollardItems.push([x, z]));

        // ── Park-2: Pond shoreline rocks (deck opening -Z / 4.1..5.3 rad kept 100% clear!) ──
        for (let i = 0; i < 12; i++) {
            const ang = -0.60 + (i / 11) * 4.35; // -0.60 .. +3.75 rad: wraps E, S, W banks cleanly
            const rr = 2.44 + (i % 2) * 0.14;
            rockItems.push({
                x: -49.6 + Math.cos(ang) * rr,
                z: 37.8 + Math.sin(ang) * rr,
                sx: 0.48 + (i % 3) * 0.18,
                sy: 0.30 + (i % 2) * 0.14,
                sz: 0.44 + ((i + 1) % 3) * 0.16,
                yaw: ang * 1.7
            });
        }
        [[-50.5, 37.1], [-49.1, 38.7], [-50.2, 38.4], [-48.6, 37.9], [-50.8, 38.0], [-48.9, 37.0], [-49.6, 36.6]].forEach(([x, z], idx) => {
            lilyItems.push({ x, z, s: 0.72 + (idx % 3) * 0.18, yaw: idx * 1.3 });
            if (idx % 2 === 0 || idx === 3) lotusItems.push({ x, z, color: idx % 4 === 0 ? 0xf472b6 : 0xfff1f2 });
        });
        [[-56.4, 26.4], [-51.4, 26.0], [-54.8, 34.8], [-49.2, 31.2], [-47.6, 41.6]].forEach(([x, z]) => addShrubCluster(x, z, 4, 0.62, true));
        // Park-2 bollard moved cleanly onto grass bank outside 2.65m pond rim!
        [[-54.8, 25.2], [-53.6, 28.0], [-51.6, 32.6], [-49.6, 34.2], [-46.6, 38.2]].forEach(([x, z]) => bollardItems.push([x, z]));

        // ── Park-3: Manicured promenade borders & playground accents (inside wall!) ──
        for (let z = -28.0; z <= 7.5; z += 6.0) {
            addShrubCluster(-60.35, z, 3, 0.44, Math.abs(z) % 12 < 6);
        }
        [[-69.6, -29.2], [-69.2, -20.0], [-68.0, -13.2], [-66.2, 2.0]].forEach(([x, z]) => addShrubCluster(x, z, 4, 0.58, true));
        [[-60.7, -28.0], [-60.7, -21.0], [-60.7, -14.0], [-60.7, -7.0], [-60.7, 0.0], [-60.7, 7.0]].forEach(([x, z]) => bollardItems.push([x, z]));

        // ── Park-4: NW Pocket Playground beds & lamps ──
        [[-85.2, -53.4], [-82.0, -55.2], [-83.0, -46.8], [-78.8, -42.8]].forEach(([x, z]) => addShrubCluster(x, z, 4, 0.58, true));
        [[-78.4, -49.2], [-81.4, -50.8], [-80.4, -47.0]].forEach(([x, z]) => bollardItems.push([x, z]));

        // Build GPU InstancedMeshes
        const makeInst = (geo, mat, items, name, setupFn) => {
            if (!items.length) return;
            const inst = new THREE.InstancedMesh(geo, mat, items.length);
            inst.name = name;
            inst.receiveShadow = true;
            inst.castShadow = false;
            inst.frustumCulled = false;
            const color = new THREE.Color();
            items.forEach((item, i) => setupFn(inst, item, i, color));
            inst.instanceMatrix.needsUpdate = true;
            if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
            polish.add(inst);
        };

        makeInst(mulchGeo, mulchMat, mulchItems, 'ParkMulchBeds', (inst, it, i) => {
            const m = metricPropMatrix(new THREE.Vector3(it.x, 0.032, it.z), 0, it.r);
            m.multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
            inst.setMatrixAt(i, m);
        });
        makeInst(hedgeGeo, hedgeMat, hedgeItems, 'ParkHedges', (inst, it, i, c) => {
            const m = metricPropMatrix(new THREE.Vector3(it.x, 0.14 * it.sy, it.z), it.yaw, 1);
            m.multiply(new THREE.Matrix4().makeScale(it.sx, it.sy, it.sz));
            inst.setMatrixAt(i, m);
            c.setHex(it.color);
            if (THREE.sRGBEncoding && c.convertSRGBToLinear) c.convertSRGBToLinear();
            inst.setColorAt(i, c);
        });
        makeInst(flowerGeo, flowerMat, flowerItems, 'ParkFlowers', (inst, it, i, c) => {
            const m = metricPropMatrix(new THREE.Vector3(it.x, it.y, it.z), i * 1.1, it.s);
            inst.setMatrixAt(i, m);
            c.setHex(it.color);
            if (THREE.sRGBEncoding && c.convertSRGBToLinear) c.convertSRGBToLinear();
            inst.setColorAt(i, c);
        });
        makeInst(rockGeo, rockMat, rockItems, 'ParkPondBoulders', (inst, it, i) => {
            const m = metricPropMatrix(new THREE.Vector3(it.x, 0.10, it.z), it.yaw, 1);
            m.multiply(new THREE.Matrix4().makeScale(it.sx, it.sy, it.sz));
            inst.setMatrixAt(i, m);
        });
        makeInst(lilyGeo, lilyMat, lilyItems, 'ParkPondLilies', (inst, it, i) => {
            const m = metricPropMatrix(new THREE.Vector3(it.x, 0.085, it.z), it.yaw, it.s);
            m.multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
            inst.setMatrixAt(i, m);
        });
        makeInst(lotusGeo, lotusMat, lotusItems, 'ParkPondLotuses', (inst, it, i, c) => {
            const m = metricPropMatrix(new THREE.Vector3(it.x, 0.15, it.z), i * 0.9, 1);
            m.multiply(new THREE.Matrix4().makeRotationX(Math.PI));
            inst.setMatrixAt(i, m);
            c.setHex(it.color);
            if (THREE.sRGBEncoding && c.convertSRGBToLinear) c.convertSRGBToLinear();
            inst.setColorAt(i, c);
        });
        makeInst(bollardPostGeo, bollardPostMat, bollardItems, 'ParkBollardPosts', (inst, [x, z], i) => {
            inst.setMatrixAt(i, metricPropMatrix(new THREE.Vector3(x, 0.18, z), 0, 1));
        });
        makeInst(bollardGlowGeo, bollardGlowMat, bollardItems, 'ParkBollardCaps', (inst, [x, z], i) => {
            inst.setMatrixAt(i, metricPropMatrix(new THREE.Vector3(x, 0.40, z), 0, 1));
        });

        // ── Park-2 Centerpiece: True-Scale 1.91m Tiered Stone Pond Fountain ──
        const fountainHolder = new THREE.Group();
        fountainHolder.name = 'Park2PondFountain';
        fountainHolder.matrixAutoUpdate = false;
        fountainHolder.matrix.copy(metricPropMatrix(new THREE.Vector3(-49.6, 0.04, 37.8), 0, 0.58));

        const fStoneCol = new THREE.Color(0xd5cec2);
        if (THREE.sRGBEncoding && fStoneCol.convertSRGBToLinear) fStoneCol.convertSRGBToLinear();
        const fStoneMat = new THREE.MeshStandardMaterial({
            map: stuccoTex, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.75, 0.75),
            roughnessMap: stuccoRough, roughness: stuccoRough ? 1.0 : 0.78,
            color: fStoneCol, metalness: 0.04, envMapIntensity: 0.32, fog: false
        });
        const fBase = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.24, 16), fStoneMat);
        fBase.position.y = 0.12;
        const fStem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.56, 12), fStoneMat);
        fStem.position.y = 0.42;
        const fBowl1 = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.22, 0.18, 16), fStoneMat);
        fBowl1.position.y = 0.68;
        const fTopStem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.38, 12), fStoneMat);
        fTopStem.position.y = 0.90;
        const fBowl2 = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.12, 0.12, 16), fStoneMat);
        fBowl2.position.y = 1.08;
        const fJetMat = new THREE.MeshBasicMaterial({ color: 0xe6f6ff, transparent: true, opacity: 0.72, depthWrite: false, fog: false });
        const fJet = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.048, 0.62, 8), fJetMat);
        fJet.position.y = 1.38;
        const fSprayMat = new THREE.MeshBasicMaterial({
            color: 0xdff4ff, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false, fog: false
        });
        parkFountainSpray = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.64, 14, 1, true), fSprayMat);
        parkFountainSpray.position.y = 1.30;
        const fRippleMat = new THREE.MeshBasicMaterial({
            color: 0xeefaff, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false, fog: false,
            polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -18
        });
        parkFountainRipple = new THREE.Mesh(new THREE.RingGeometry(0.76, 0.88, 28), fRippleMat);
        parkFountainRipple.rotation.x = -Math.PI / 2;
        parkFountainRipple.position.y = 0.055;
        fountainHolder.add(fBase, fStem, fBowl1, fTopStem, fBowl2, fJet, parkFountainSpray, parkFountainRipple);
        polish.add(fountainHolder);

        // ── True-Scale 0.98m Architectural Stone Planter Urns (clear of mulch beds & deck) ──
        const urnLocations = [
            [82.7, 4.1], [85.1, 3.2], [82.9, 7.6], [85.6, 6.7], // Park-1 welcome cross-axis corners
            [-51.9, 34.7], [-47.8, 34.9]                        // Park-2 timber viewing deck flankers
        ];
        const urnBaseGeo = new THREE.CylinderGeometry(0.16, 0.12, 0.28, 12);
        const urnRimGeo = new THREE.CylinderGeometry(0.18, 0.15, 0.06, 12);
        const urnBushGeo = new THREE.DodecahedronGeometry(0.16, 1);
        const urnBushCol = new THREE.Color(0x3a6e3e);
        if (THREE.sRGBEncoding && urnBushCol.convertSRGBToLinear) urnBushCol.convertSRGBToLinear();
        const urnBushMat = new THREE.MeshStandardMaterial({
            map: foliageTex, normalMap: foliageNormal, normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: foliageRough, roughness: foliageRough ? 1.0 : 0.90,
            color: urnBushCol, envMapIntensity: 0.20, fog: false
        });
        makeInst(urnBaseGeo, fStoneMat, urnLocations, 'ParkPlanterUrns', (inst, [x, z], i) => {
            inst.setMatrixAt(i, metricPropMatrix(new THREE.Vector3(x, 0.14, z), 0, 1));
        });
        makeInst(urnRimGeo, fStoneMat, urnLocations, 'ParkPlanterRims', (inst, [x, z], i) => {
            inst.setMatrixAt(i, metricPropMatrix(new THREE.Vector3(x, 0.29, z), 0, 1));
        });
        makeInst(urnBushGeo, urnBushMat, urnLocations, 'ParkPlanterTopiaries', (inst, [x, z], i) => {
            const m = metricPropMatrix(new THREE.Vector3(x, 0.40, z), i * 1.3, 1);
            m.multiply(new THREE.Matrix4().makeScale(1.05, 0.86, 1.05));
            inst.setMatrixAt(i, m);
        });
    }

    function addParkPlayEquipment(parent) {
        const playGroup = new THREE.Group();
        playGroup.name = 'ParkPlayEquipment';
        parent.add(playGroup);

        const { roofTex, roofNormal, roofRough } = getParkTextures();
        const { timberTex, timberNormal, timberRough, stuccoTex, stuccoNormal, stuccoRough, sandTex, sandNormal, sandRough } = getArchitecturalTextures();
        const poleMat = new THREE.MeshStandardMaterial({
            color: 0x2a3342, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.18, 0.18),
            roughnessMap: stuccoRough, roughness: stuccoRough ? 1.0 : 0.34, metalness: 0.72, envMapIntensity: 0.85
        });
        const redMat = new THREE.MeshStandardMaterial({
            color: 0xdc2626, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.22, 0.22),
            roughness: 0.34, metalness: 0.18, envMapIntensity: 0.52
        });
        const yellowMat = new THREE.MeshStandardMaterial({
            color: 0xeab308, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.22, 0.22),
            roughness: 0.34, metalness: 0.18, envMapIntensity: 0.52
        });
        const blueMat = new THREE.MeshStandardMaterial({
            color: 0x2563eb, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.16, 0.16),
            roughness: 0.26, metalness: 0.08, envMapIntensity: 0.56
        });
        const woodMat = new THREE.MeshStandardMaterial({
            map: timberTex, normalMap: timberNormal, normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: timberRough, roughness: timberRough ? 1.0 : 0.76,
            color: 0xe2ceb8, envMapIntensity: 0.32
        });
        const stoneBaseMat = new THREE.MeshStandardMaterial({
            map: stuccoTex, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.75, 0.75),
            roughnessMap: stuccoRough, roughness: stuccoRough ? 1.0 : 0.84,
            color: 0xd6cfc2, envMapIntensity: 0.30
        });
        const sandMat = new THREE.MeshStandardMaterial({
            map: sandTex, normalMap: sandNormal, normalScale: new THREE.Vector2(0.80, 0.80),
            roughnessMap: sandRough, roughness: sandRough ? 1.0 : 0.95,
            color: 0xffffff, envMapIntensity: 0.18
        });
        const roofMat = new THREE.MeshStandardMaterial({
            map: roofTex, normalMap: roofNormal, normalScale: new THREE.Vector2(1.0, 1.0),
            roughnessMap: roofRough, roughness: roofRough ? 1.0 : 0.70,
            color: 0xffffff, envMapIntensity: 0.30
        });
        const bronzeFinialMat = new THREE.MeshStandardMaterial({ color: 0xc29546, roughness: 0.28, metalness: 0.82, envMapIntensity: 0.95 });
        const lanternGlowMat = new THREE.MeshStandardMaterial({
            color: 0xfff7dc, emissive: 0xffdf9e, emissiveIntensity: 0.25, roughness: 0.2
        });
        streetLightEmissiveMaterials.push(lanternGlowMat);

        function mountEquip(localGroup, x, z, yaw, scale = 1) {
            const holder = new THREE.Group();
            const m = metricPropMatrix(new THREE.Vector3(x, 0.035, z), yaw, scale);
            holder.matrixAutoUpdate = false;
            holder.matrix.copy(m);
            holder.add(localGroup);
            playGroup.add(holder);
        }

        function addSegment(group, x0, y0, z0, x1, y1, z1, r, mat) {
            const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1);
            const len = a.distanceTo(b);
            const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
            mesh.position.copy(a).add(b).multiplyScalar(0.5);
            mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
            group.add(mesh);
        }

        function addSwingSet(x, z, yaw, scale = 0.92) {
            const g = new THREE.Group();
            const topY = 1.75, halfW = 1.25, legZ = 0.68;
            addSegment(g, -halfW - 0.1, topY, 0, halfW + 0.1, topY, 0, 0.045, poleMat);
            [-halfW, halfW].forEach(lx => {
                addSegment(g, lx, topY, 0, lx, 0, -legZ, 0.04, redMat);
                addSegment(g, lx, topY, 0, lx, 0, legZ, 0.04, redMat);
            });
            [-0.45, 0.45].forEach(sx => {
                [-0.16, 0.16].forEach(cx => addSegment(g, sx + cx, topY, 0, sx + cx, 0.48, 0, 0.012, poleMat));
                const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.045, 0.22), yellowMat);
                seat.position.set(sx, 0.48, 0);
                g.add(seat);
            });
            mountEquip(g, x, z, yaw, scale);
        }

        function addSlideTower(x, z, yaw) {
            const g = new THREE.Group();
            const deckY = 1.0, half = 0.55;
            const deck = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.09, 1.15), woodMat);
            deck.position.y = deckY;
            g.add(deck);
            [[-half, -half], [half, -half], [-half, half], [half, half]].forEach(([px, pz]) => {
                addSegment(g, px, 0, pz, px, 2.05, pz, 0.04, woodMat);
            });
            // Side safety rails on deck
            [-half, half].forEach(rx => addSegment(g, rx, deckY + 0.42, -half, rx, deckY + 0.42, half, 0.025, yellowMat));
            const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.98, 0.65, 4), roofMat);
            canopy.position.y = 2.35;
            canopy.rotation.y = Math.PI / 4;
            g.add(canopy);
            // Connected slide chute extending forward (+Z) from deck edge (0.55, 1.0) down to (1.95, 0.05)
            const sDx = 1.95 - 0.52, sDy = deckY - 0.05;
            const sLen = Math.hypot(sDx, sDy);
            const sPitch = Math.atan2(sDy, sDx);
            const chute = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, sLen), blueMat);
            chute.position.set(0, (deckY + 0.05) / 2, (0.52 + 1.95) / 2);
            chute.rotation.x = sPitch;
            g.add(chute);
            [-0.24, 0.24].forEach(sx => addSegment(g, sx, deckY + 0.06, 0.52, sx, 0.09, 1.95, 0.025, yellowMat));
            // Connected staircase with stringers on (-Z) from (-1.35, 0) up to (-0.52, deckY)
            [-0.24, 0.24].forEach(sx => addSegment(g, sx, 0, -1.35, sx, deckY, -0.52, 0.025, redMat));
            for (let i = 0; i < 4; i++) {
                const f = (i + 0.5) / 4;
                const rung = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.045, 0.16), woodMat);
                rung.position.set(0, f * deckY, -1.35 + f * (1.35 - 0.52));
                g.add(rung);
            }
            mountEquip(g, x, z, yaw, 0.64);
        }

        function addSeesaw(x, z, yaw, scale = 0.64) {
            const g = new THREE.Group();
            const pivotH = 0.42, tilt = 0.20;
            const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.16, pivotH, 8), poleMat);
            pivot.position.y = pivotH / 2;
            g.add(pivot);
            const boardGroup = new THREE.Group();
            boardGroup.position.y = pivotH;
            boardGroup.rotation.z = tilt;
            boardGroup.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.065, 0.26), redMat));
            [-0.95, 0.95].forEach(hx => {
                const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.22, 6), yellowMat);
                handle.position.set(hx, 0.12, 0);
                boardGroup.add(handle);
            });
            g.add(boardGroup);
            mountEquip(g, x, z, yaw, scale);
        }

        function addSandbox(x, z, yaw) {
            const g = new THREE.Group();
            const cedarMat = new THREE.MeshStandardMaterial({
                map: timberTex, normalMap: timberNormal, normalScale: new THREE.Vector2(1.05, 1.05),
                roughnessMap: timberRough, roughness: timberRough ? 1.0 : 0.80,
                color: 0xc29268, envMapIntensity: 0.28
            });
            const goldenSandMat = new THREE.MeshStandardMaterial({
                map: sandTex, normalMap: sandNormal, normalScale: new THREE.Vector2(0.95, 0.95),
                roughnessMap: sandRough, roughness: sandRough ? 1.0 : 0.94,
                color: 0xffffff, envMapIntensity: 0.18
            });
            const rim = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.30, 1.92), cedarMat);
            rim.position.y = 0.22;
            g.add(rim);
            const sand = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.24, 1.56), goldenSandMat);
            sand.position.y = 0.27;
            g.add(sand);
            // Corner bench seats & colorful toy bucket/spade
            [[-0.92, -0.78], [0.92, -0.78], [-0.92, 0.78], [0.92, 0.78]].forEach(([cx, cz]) => {
                const cap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.07, 0.36), yellowMat);
                cap.position.set(cx, 0.39, cz);
                g.add(cap);
            });
            const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.19, 8), blueMat);
            bucket.position.set(0.32, 0.44, 0.20);
            g.add(bucket);
            const spade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.05), redMat);
            spade.position.set(-0.26, 0.45, -0.18);
            spade.rotation.z = 0.45;
            g.add(spade);
            mountEquip(g, x, z, yaw, 0.64);
        }

        function addMerryGoRound(x, z) {
            const g = new THREE.Group();
            const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.05, 0.11, 24), yellowMat);
            disc.position.y = 0.11;
            g.add(disc);
            const rimRing = new THREE.Mesh(new THREE.TorusGeometry(1.00, 0.04, 8, 24), redMat);
            rimRing.rotation.x = Math.PI / 2;
            rimRing.position.y = 0.16;
            g.add(rimRing);
            addSegment(g, 0, 0.12, 0, 0, 0.80, 0, 0.08, poleMat);
            const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), bronzeFinialMat);
            cap.position.y = 0.82;
            g.add(cap);
            for (let i = 0; i < 4; i++) {
                const a = (i * Math.PI) / 2;
                const rx = Math.cos(a) * 0.82, rz = Math.sin(a) * 0.82;
                addSegment(g, rx, 0.16, rz, rx, 0.68, rz, 0.028, blueMat);
                addSegment(g, rx, 0.68, rz, 0, 0.68, 0, 0.028, redMat);
            }
            mountEquip(g, x, z, 0, 0.64);
        }

        function addParkGazebo(x, z, yaw) {
            const g = new THREE.Group();
            // Stepped hexagonal stone & timber plinth
            const step1 = new THREE.Mesh(new THREE.CylinderGeometry(1.86, 1.94, 0.10, 6), stoneBaseMat);
            step1.position.y = 0.05;
            step1.receiveShadow = true;
            g.add(step1);
            const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.58, 1.64, 0.12, 6), woodMat);
            pad.position.y = 0.14;
            pad.receiveShadow = true;
            g.add(pad);
            // Columns + railing panels (leave two entry openings opposite each other!)
            for (let i = 0; i < 6; i++) {
                const a = (i * Math.PI) / 3;
                const px = Math.cos(a) * 1.34, pz = Math.sin(a) * 1.34;
                addSegment(g, px, 0.18, pz, px, 2.15, pz, 0.06, poleMat);
                // Short decorative column plinth collar
                const base = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.11, 0.22, 6), stoneBaseMat);
                base.position.set(px, 0.29, pz);
                g.add(base);
                // Knee brace curving inward up to eaves
                const nx = Math.cos(a) * 0.92, nz = Math.sin(a) * 0.92;
                addSegment(g, px, 1.72, pz, nx, 2.12, nz, 0.032, bronzeFinialMat);
                // Perimeter top rail & inner wooden bench on 4 of the 6 sides (open front/back entry!)
                if (i !== 0 && i !== 3) {
                    const na = ((i + 1) * Math.PI) / 3;
                    const qx = Math.cos(na) * 1.34, qz = Math.sin(na) * 1.34;
                    addSegment(g, px, 0.78, pz, qx, 0.78, qz, 0.032, bronzeFinialMat);
                    const mx = (px + qx) / 2 * 0.88, mz = (pz + qz) / 2 * 0.88;
                    const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.07, 0.34), woodMat);
                    benchSeat.position.set(mx, 0.48, mz);
                    benchSeat.rotation.y = -(a + na) / 2 + Math.PI / 2;
                    g.add(benchSeat);
                }
            }
            // Fascia eaves ring + terracotta shingled hexagonal roof + bronze finial spire
            const eaves = new THREE.Mesh(new THREE.CylinderGeometry(1.94, 1.90, 0.11, 6), poleMat);
            eaves.position.y = 2.15;
            g.add(eaves);
            const roof = new THREE.Mesh(new THREE.ConeGeometry(2.04, 0.92, 6), roofMat);
            roof.position.y = 2.62;
            roof.castShadow = true;
            g.add(roof);
            const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), bronzeFinialMat);
            finial.position.y = 3.12;
            g.add(finial);
            const spire = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.34, 8), bronzeFinialMat);
            spire.position.y = 3.32;
            g.add(spire);
            // Hanging warm architectural lantern inside the gazebo ceiling
            addSegment(g, 0, 2.14, 0, 0, 1.78, 0, 0.018, poleMat);
            const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), lanternGlowMat);
            lantern.position.y = 1.66;
            g.add(lantern);
            mountEquip(g, x, z, yaw, 0.64);
        }

        // Park-3 Main Playground (all stations tucked strictly inside west perimeter wall!)
        addSwingSet(-67.6, -25.8, 0.22, 0.68);
        addSlideTower(-66.0, -16.8, Math.PI / 2);
        addSandbox(-66.4, -9.8, 0.20);
        addSeesaw(-65.0, -3.5, 0.15, 0.64);
        addMerryGoRound(-63.8, 4.2);

        // Park-2 Pond Garden & Gazebo
        addSeesaw(-48.6, 26.8, -0.35, 0.64);
        addParkGazebo(-53.0, 30.2, 0.40);

        // Park-1 Welcome Gazebo
        addParkGazebo(84.0, 5.8, -0.45);

        // Park-4 NW Pocket Playground
        addSwingSet(-83.4, -52.5, 0.55, 0.68);
        addSeesaw(-80.2, -44.8, 0.55, 0.64);
    }

    /**
     * Build the reference-exact Avatar 3 Entrance Arch (1:1 twin of the user's photo):
     * wide sweeping 2.25:1 white stucco ribbon, deep walnut trim, ribbed teak-wood soffit tunnel
     * with 6 warm pot-lights, hollow glowing travertine guard cabin with corner wrap-around glass
     * + desk/officer/plant + sconce + planter wall, flush 3D dimensional ASPIREALTY channel letters,
     * prominent official AVATAR 3 logo, orange boom barriers, speed breaker, white zebra bars,
     * and cobalt-blue / white entrance kerbstones.
     */
    function createEntranceArchTextures() {
        const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
        const wrapTex = (cvs, rx = 1, ry = 1) => {
            const t = new THREE.CanvasTexture(cvs);
            t.wrapS = THREE.RepeatWrapping;
            t.wrapT = THREE.RepeatWrapping;
            t.repeat.set(rx, ry);
            t.anisotropy = maxAniso;
            if (THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
            t.needsUpdate = true;
            return t;
        };

        // 1. Rich warm golden-teak wood-slat soffit texture (20 slats w/ deep shadow grooves) + 3-map PBR
        const woodCvs = document.createElement('canvas');
        woodCvs.width = 512; woodCvs.height = 512;
        const wctx = woodCvs.getContext('2d');
        wctx.fillStyle = '#261306';
        wctx.fillRect(0, 0, 512, 512);
        const slatCount = 20;
        const slatH = 512 / slatCount;
        for (let i = 0; i < slatCount; i++) {
            const y = i * slatH;
            const d = ((i * 7) % 5) - 2;
            const r = Math.min(234, Math.max(194, 214 + d * 7));
            const g = Math.min(176, Math.max(132, 154 + d * 6));
            const b = Math.min(112, Math.max(70, 90 + d * 4));
            wctx.fillStyle = `rgb(${r},${g},${b})`;
            wctx.fillRect(0, y + 3.5, 512, slatH - 6.0);
            // Dark recessed shadow groove + subtle warm bevel edge highlight
            wctx.fillStyle = 'rgba(28,12,4,0.82)';
            wctx.fillRect(0, y, 512, 3.2);
            wctx.fillStyle = 'rgba(255,228,186,0.28)';
            wctx.fillRect(0, y + 3.5, 512, 2.0);
            for (let k = 0; k < 5; k++) {
                wctx.fillStyle = `rgba(82,42,14,${(0.10 + (k % 2) * 0.06).toFixed(2)})`;
                wctx.fillRect(0, y + 6 + k * 3.4, 512, 1.2);
            }
        }
        const woodTex = wrapTex(woodCvs, 3, 1);
        const woodPBR = derivePBRMaps(woodCvs, { maxSize: 512, normalStrength: 3.4, minRough: 0.46, maxRough: 0.94, repeat: woodTex.repeat });

        // 2. Warm honey-crema travertine sandstone cabin texture with soft golden top cove glow + 3-map PBR
        const stoneCvs = document.createElement('canvas');
        stoneCvs.width = 512; stoneCvs.height = 512;
        const sctx = stoneCvs.getContext('2d');
        const grad = sctx.createLinearGradient(0, 0, 0, 512);
        grad.addColorStop(0.00, '#ffe8b4');
        grad.addColorStop(0.16, '#f6d8a2');
        grad.addColorStop(0.55, '#e8c790');
        grad.addColorStop(1.00, '#d8b279');
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, 512, 512);
        // Subtle warm golden cove wash near top & right outer arch edge
        const coveWash = sctx.createRadialGradient(256, 36, 30, 256, 60, 290);
        coveWash.addColorStop(0.0, 'rgba(255, 224, 148, 0.45)');
        coveWash.addColorStop(0.55, 'rgba(255, 206, 118, 0.16)');
        coveWash.addColorStop(1.0, 'rgba(255, 196, 100, 0)');
        sctx.fillStyle = coveWash;
        sctx.fillRect(0, 0, 512, 320);
        for (let y = 0; y < 512; y += 64) {
            sctx.fillStyle = 'rgba(115, 82, 46, 0.16)';
            sctx.fillRect(0, y, 512, 2);
            sctx.fillStyle = 'rgba(255, 248, 232, 0.18)';
            sctx.fillRect(0, y + 2, 512, 1.5);
        }
        for (let i = 0; i < 140; i++) {
            const ry = (i * 41) % 512;
            const rx = (i * 89) % 512;
            const rw = 34 + (i * 23) % 130;
            sctx.fillStyle = (i % 2 === 0) ? 'rgba(255,246,228,0.14)' : 'rgba(128,92,52,0.09)';
            sctx.fillRect(rx, ry, rw, 2 + (i % 2));
        }
        const stoneTex = wrapTex(stoneCvs, 1, 1);
        const stonePBR = derivePBRMaps(stoneCvs, { maxSize: 512, normalStrength: 2.2, minRough: 0.62, maxRough: 0.92, repeat: stoneTex.repeat });

        // 3. High-DPI ASPIREALTY solid architectural channel-letter texture (2048x320, no white halo!)
        const brandCvs = document.createElement('canvas');
        brandCvs.width = 2048; brandCvs.height = 320;
        const bctx = brandCvs.getContext('2d');
        bctx.clearRect(0, 0, 2048, 320);
        bctx.font = 'bold 258px Georgia, "Times New Roman", serif';
        bctx.textBaseline = 'alphabetic';
        bctx.textAlign = 'left';
        const parts = [
            { text: 'ASPI', color: '#0b296d' },
            { text: 'RE', color: '#1b94db' },
            { text: 'ALTY', color: '#0b296d' }
        ];
        const totalW = parts.reduce((sum, p) => sum + bctx.measureText(p.text).width, 0);
        let cx = (2048 - totalW) / 2;
        const baseY = 266;
        parts.forEach(p => {
            bctx.fillStyle = p.color;
            bctx.fillText(p.text, cx, baseY);
            cx += bctx.measureText(p.text).width;
        });
        const brandTex = new THREE.CanvasTexture(brandCvs);
        brandTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) brandTex.encoding = THREE.sRGBEncoding;
        brandTex.needsUpdate = true;

        // 4. Warm lit security guardroom interior backdrop (512x256)
        const intCvs = document.createElement('canvas');
        intCvs.width = 512; intCvs.height = 256;
        const ictx = intCvs.getContext('2d');
        const ig = ictx.createLinearGradient(0, 0, 0, 256);
        ig.addColorStop(0.0, '#ffe3a2');
        ig.addColorStop(0.45, '#e8bc72');
        ig.addColorStop(1.0, '#b97e3c');
        ictx.fillStyle = ig;
        ictx.fillRect(0, 0, 512, 256);
        // Subtle vertical walnut feature slat panel behind the guard
        for (let sx = 30; sx < 200; sx += 18) {
            ictx.fillStyle = sx % 36 === 0 ? 'rgba(92,52,24,0.34)' : 'rgba(130,78,38,0.22)';
            ictx.fillRect(sx, 20, 10, 210);
        }
        // Subtle framed wall art / monitor glow accent + potted plant hint on right
        ictx.fillStyle = 'rgba(255,248,220,0.55)';
        ictx.fillRect(250, 54, 108, 72);
        ictx.strokeStyle = 'rgba(65,42,20,0.55)';
        ictx.lineWidth = 6;
        ictx.strokeRect(250, 54, 108, 72);
        ictx.fillStyle = 'rgba(52,102,48,0.58)';
        for (let p = 0; p < 5; p++) {
            ictx.beginPath();
            ictx.ellipse(425 + (p - 2) * 14, 162 - Math.abs(p - 2) * 12, 16, 46, (p - 2) * 0.25, 0, Math.PI * 2);
            ictx.fill();
        }
        const cabinInteriorTex = new THREE.CanvasTexture(intCvs);
        if (THREE.sRGBEncoding) cabinInteriorTex.encoding = THREE.sRGBEncoding;

        // 5. Crisp reflective red/white diagonal boom barrier stripes (512x64) + PBR
        const boomCvs = document.createElement('canvas');
        boomCvs.width = 512; boomCvs.height = 64;
        const kctx = boomCvs.getContext('2d');
        kctx.fillStyle = '#f8fafc';
        kctx.fillRect(0, 0, 512, 64);
        kctx.fillStyle = '#dc2626';
        for (let x = -64; x < 576; x += 64) {
            kctx.beginPath();
            kctx.moveTo(x, 64); kctx.lineTo(x + 28, 64); kctx.lineTo(x + 52, 0); kctx.lineTo(x + 24, 0);
            kctx.closePath(); kctx.fill();
        }
        const boomTex = new THREE.CanvasTexture(boomCvs);
        boomTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) boomTex.encoding = THREE.sRGBEncoding;
        const boomPBR = derivePBRMaps(boomCvs, { maxSize: 256, normalStrength: 0.6, minRough: 0.26, maxRough: 0.44 });

        // 6. Alternating safety-yellow & charcoal rubber speed breaker (512x64) + PBR
        const sbCvs = document.createElement('canvas');
        sbCvs.width = 512; sbCvs.height = 64;
        const sbCtx = sbCvs.getContext('2d');
        for (let i = 0; i < 16; i++) {
            sbCtx.fillStyle = i % 2 === 0 ? '#1e2228' : '#eab308';
            sbCtx.fillRect(i * 32, 0, 32, 64);
            // Molded rubber grip ribs
            sbCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(60,40,0,0.16)';
            sbCtx.fillRect(i * 32 + 2, 16, 28, 4);
            sbCtx.fillRect(i * 32 + 2, 42, 28, 4);
        }
        const speedBreakerTex = new THREE.CanvasTexture(sbCvs);
        speedBreakerTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) speedBreakerTex.encoding = THREE.sRGBEncoding;
        const sbPBR = derivePBRMaps(sbCvs, { maxSize: 256, normalStrength: 1.8, minRough: 0.62, maxRough: 0.92 });

        // 7. Soft radial warm-amber LED halo glow texture for soffit pot-lights (64x64)
        const haloCvs = document.createElement('canvas');
        haloCvs.width = 64; haloCvs.height = 64;
        const hctx = haloCvs.getContext('2d');
        const hg = hctx.createRadialGradient(32, 32, 2, 32, 32, 32);
        hg.addColorStop(0.0, 'rgba(255, 245, 200, 0.95)');
        hg.addColorStop(0.32, 'rgba(255, 206, 112, 0.52)');
        hg.addColorStop(0.7, 'rgba(255, 168, 56, 0.16)');
        hg.addColorStop(1.0, 'rgba(255, 150, 40, 0.0)');
        hctx.fillStyle = hg;
        hctx.fillRect(0, 0, 64, 64);
        const potHaloTex = new THREE.CanvasTexture(haloCvs);

        return {
            woodTex, woodNormal: woodPBR.normalMap, woodRough: woodPBR.roughnessMap,
            stoneTex, stoneNormal: stonePBR.normalMap, stoneRough: stonePBR.roughnessMap,
            brandTex, cabinInteriorTex, potHaloTex,
            boomTex, boomNormal: boomPBR.normalMap, boomRough: boomPBR.roughnessMap,
            speedBreakerTex, sbNormal: sbPBR.normalMap, sbRough: sbPBR.roughnessMap
        };
    }

    function createRibbonGeometry(points2D, thickness, depth, bevel = 0.04) {
        const shape = new THREE.Shape();
        const outer = points2D.outer;
        const inner = points2D.inner;
        shape.moveTo(outer[0][0], outer[0][1]);
        for (let i = 1; i < outer.length; i++) shape.lineTo(outer[i][0], outer[i][1]);
        for (let i = inner.length - 1; i >= 0; i--) shape.lineTo(inner[i][0], inner[i][1]);
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, {
            depth,
            bevelEnabled: bevel > 0,
            bevelThickness: bevel,
            bevelSize: bevel,
            bevelSegments: 2,
            curveSegments: 24
        });
        geo.translate(0, 0, -depth / 2);
        geo.computeVertexNormals();
        return geo;
    }

    function setupEntranceArch() {
        if (!layoutWorldGroup) return;
        const existing = layoutWorldGroup.getObjectByName('Avatar3EntranceArch');
        if (existing) layoutWorldGroup.remove(existing);

        const arch = new THREE.Group();
        arch.name = 'Avatar3EntranceArch';

        const {
            woodTex, woodNormal, woodRough,
            stoneTex, stoneNormal, stoneRough,
            brandTex, cabinInteriorTex, potHaloTex,
            boomTex, boomNormal, boomRough,
            speedBreakerTex, sbNormal, sbRough
        } = createEntranceArchTextures();
        const { stuccoTex, stuccoNormal, stuccoRough, mulchTex, mulchNormal, mulchRough, foliageTex, foliageNormal, foliageRough } = getArchitecturalTextures();
        const toLin = hex => {
            const c = new THREE.Color(hex);
            if (THREE.sRGBEncoding && c.convertSRGBToLinear) c.convertSRGBToLinear();
            return c;
        };

        // Full 3-map PBR materials tuned to the reference photograph
        const whiteMat = new THREE.MeshStandardMaterial({
            map: stuccoTex, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.45, 0.45),
            roughnessMap: stuccoRough, roughness: stuccoRough ? 1.0 : 0.72,
            color: toLin(0xf5f2eb), metalness: 0.02, envMapIntensity: 0.40, fog: false
        });
        const darkTrimMat = new THREE.MeshStandardMaterial({
            map: woodTex, normalMap: woodNormal, normalScale: new THREE.Vector2(0.75, 0.75),
            color: toLin(0x7c4820), emissive: toLin(0x3a1c08), emissiveIntensity: 0.28,
            roughness: 0.56, metalness: 0.06, envMapIntensity: 0.42, fog: false
        });
        const woodMat = new THREE.MeshStandardMaterial({
            map: woodTex, normalMap: woodNormal, normalScale: new THREE.Vector2(1.25, 1.25),
            roughnessMap: woodRough, roughness: woodRough ? 1.0 : 0.54,
            color: 0xffffff, emissive: toLin(0xffcb80), emissiveMap: woodTex, emissiveIntensity: 0.62,
            metalness: 0.04, envMapIntensity: 0.42, fog: false
        });
        const stoneMat = new THREE.MeshStandardMaterial({
            map: stoneTex, normalMap: stoneNormal, normalScale: new THREE.Vector2(0.90, 0.90),
            roughnessMap: stoneRough, roughness: stoneRough ? 1.0 : 0.72,
            color: 0xffffff, metalness: 0.02, envMapIntensity: 0.34, fog: false
        });
        const bronzeMat = new THREE.MeshStandardMaterial({
            color: toLin(0x261c14), roughness: 0.30, metalness: 0.72, envMapIntensity: 0.90, fog: false
        });
        const glassMat = new THREE.MeshStandardMaterial({
            color: toLin(0xdbeafe), roughness: 0.06, metalness: 0.55, envMapIntensity: 1.40,
            transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, fog: false
        });
        const intWallMat = new THREE.MeshBasicMaterial({
            map: cabinInteriorTex, toneMapped: false, fog: false
        });
        const ledMat = new THREE.MeshStandardMaterial({
            color: 0xfff8dc, emissive: 0xffd56a, emissiveIntensity: 1.65, roughness: 0.18, toneMapped: false, fog: false
        });
        streetLightEmissiveMaterials.push(ledMat);
        const ledHaloMat = new THREE.MeshBasicMaterial({
            map: potHaloTex, color: 0xffe4a0, transparent: true, opacity: 0.85,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false
        });
        const orangePedMat = new THREE.MeshStandardMaterial({
            color: toLin(0xe3502b), roughness: 0.24, metalness: 0.18, envMapIntensity: 0.90, fog: false
        });
        const steelMat = new THREE.MeshStandardMaterial({
            color: toLin(0xd5dae0), roughness: 0.20, metalness: 0.88, envMapIntensity: 1.15, fog: false
        });
        const boomMat = new THREE.MeshStandardMaterial({
            map: boomTex, normalMap: boomNormal, normalScale: new THREE.Vector2(0.4, 0.4),
            roughnessMap: boomRough, roughness: boomRough ? 1.0 : 0.34,
            metalness: 0.15, envMapIntensity: 0.65, fog: false
        });

        // 1. Exact photo-proportioned asymmetrical 2.25:1 spline profile (flat bridge y=4.68 -> crest y=5.42)
        const outerCurve = new THREE.SplineCurve([
            new THREE.Vector2(-5.15, 0.00),
            new THREE.Vector2(-5.42, 1.45),
            new THREE.Vector2(-5.15, 3.05),
            new THREE.Vector2(-4.15, 4.25),
            new THREE.Vector2(-2.65, 4.68),
            new THREE.Vector2(-0.50, 4.68),
            new THREE.Vector2(1.55, 4.68),
            new THREE.Vector2(3.35, 5.15),
            new THREE.Vector2(4.85, 5.42),
            new THREE.Vector2(6.08, 4.92),
            new THREE.Vector2(6.72, 3.15),
            new THREE.Vector2(6.88, 0.00)
        ]);
        const midTrimCurve = new THREE.SplineCurve([
            new THREE.Vector2(-4.78, 0.00),
            new THREE.Vector2(-5.04, 1.42),
            new THREE.Vector2(-4.78, 2.94),
            new THREE.Vector2(-3.86, 4.00),
            new THREE.Vector2(-2.55, 4.35),
            new THREE.Vector2(-0.50, 4.35),
            new THREE.Vector2(1.55, 4.35),
            new THREE.Vector2(3.35, 4.82),
            new THREE.Vector2(4.82, 5.08),
            new THREE.Vector2(5.82, 4.60),
            new THREE.Vector2(6.38, 3.05),
            new THREE.Vector2(6.52, 0.00)
        ]);
        const innerCurve = new THREE.SplineCurve([
            new THREE.Vector2(-4.48, 0.00),
            new THREE.Vector2(-4.72, 1.38),
            new THREE.Vector2(-4.45, 2.82),
            new THREE.Vector2(-3.58, 3.78),
            new THREE.Vector2(-2.45, 4.08),
            new THREE.Vector2(-0.50, 4.08),
            new THREE.Vector2(1.55, 4.08),
            new THREE.Vector2(3.30, 4.54),
            new THREE.Vector2(4.78, 4.80),
            new THREE.Vector2(5.62, 4.36),
            new THREE.Vector2(6.14, 2.96),
            new THREE.Vector2(6.28, 0.00)
        ]);

        const outerPts = outerCurve.getPoints(64).map(v => [v.x, v.y]);
        const midPts = midTrimCurve.getPoints(64).map(v => [v.x, v.y]);
        const innerPts = innerCurve.getPoints(64).map(v => [v.x, v.y]);

        const ARCH_DEPTH = 3.15;

        // Crisp white stucco outer ribbon
        const outerShellGeo = createRibbonGeometry({ outer: outerPts, inner: midPts }, 0.34, ARCH_DEPTH, 0.04);
        const outerShell = new THREE.Mesh(outerShellGeo, whiteMat);
        outerShell.name = 'ArchWhiteShell';
        outerShell.castShadow = true;
        outerShell.receiveShadow = true;
        arch.add(outerShell);

        // Recessed dark walnut fascia trim band
        const trimGeo = createRibbonGeometry({ outer: midPts, inner: innerPts }, 0.26, ARCH_DEPTH - 0.14, 0.02);
        const trimMesh = new THREE.Mesh(trimGeo, darkTrimMat);
        trimMesh.name = 'ArchWalnutTrim';
        trimMesh.receiveShadow = true;
        arch.add(trimMesh);

        // Deep ribbed teak-wood curved inner soffit tunnel
        const soffitGeo = new THREE.BufferGeometry();
        const sPos = [], sUv = [], sIdx = [];
        const halfD = (ARCH_DEPTH - 0.22) / 2;
        const innerVecs = innerCurve.getPoints(64);
        let arcLen = 0;
        for (let i = 0; i < innerVecs.length; i++) {
            const p = innerVecs[i];
            if (i > 0) arcLen += p.distanceTo(innerVecs[i - 1]);
            sPos.push(p.x, p.y, -halfD, p.x, p.y, halfD);
            const u = arcLen / 3.8;
            sUv.push(u, 0, u, 1);
            if (i < innerVecs.length - 1) {
                const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
                sIdx.push(a, c, b, b, c, d);
            }
        }
        soffitGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
        soffitGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
        soffitGeo.setIndex(sIdx);
        soffitGeo.computeVertexNormals();
        const soffitMat = woodMat.clone();
        soffitMat.side = THREE.DoubleSide;
        const woodSoffit = new THREE.Mesh(soffitGeo, soffitMat);
        woodSoffit.name = 'ArchWoodSoffit';
        arch.add(woodSoffit);

        const sampleInnerY = xVal => {
            let bestY = 4.08, bestD = Infinity;
            for (const v of innerVecs) {
                if (v.y < 3.0) continue;
                const dd = Math.abs(v.x - xVal);
                if (dd < bestD) { bestD = dd; bestY = v.y; }
            }
            return bestY;
        };

        // 2. Six recessed warm LED pot-lights seated cleanly below the exact curved wood soffit height
        const potTrimGeo = new THREE.RingGeometry(0.088, 0.130, 18);
        const ledGeo = new THREE.CircleGeometry(0.090, 18);
        const haloGeo = new THREE.PlaneGeometry(0.72, 0.72);
        [-1.70, -0.05, 1.55].forEach(lx => {
            const sy = sampleInnerY(lx);
            [-0.74, 0.74].forEach(lz => {
                const bezel = new THREE.Mesh(potTrimGeo, bronzeMat);
                bezel.rotation.x = Math.PI / 2;
                bezel.position.set(lx, sy - 0.016, lz);
                arch.add(bezel);
                const led = new THREE.Mesh(ledGeo, ledMat);
                led.rotation.x = Math.PI / 2;
                led.position.set(lx, sy - 0.022, lz);
                arch.add(led);
                const halo = new THREE.Mesh(haloGeo, ledHaloMat);
                halo.rotation.x = Math.PI / 2;
                halo.position.set(lx, sy - 0.032, lz);
                arch.add(halo);
            });
        });

        // 3. Hollow Warm-Glowing Travertine Guard Cabin contoured cleanly beneath the arch crest
        const cabinGroup = new THREE.Group();
        cabinGroup.name = 'ArchGuardCabin';
        const cabX = 4.72;
        const cabW = 2.72;
        const cabD = 2.44;
        const cabLeft = cabX - cabW / 2;   // 3.36
        const cabRight = cabX + cabW / 2;  // 6.08

        // Lower solid travertine knee-wall (y = 0..0.96)
        const cabLower = new THREE.Mesh(new THREE.BoxGeometry(cabW, 0.96, cabD), stoneMat);
        cabLower.position.set(cabX, 0.48, 0);
        cabLower.castShadow = true;
        cabLower.receiveShadow = true;
        cabinGroup.add(cabLower);

        // Contoured upper travertine logo facade following innerCurve + 0.06 (zero poke, zero gap!)
        const upperShape = new THREE.Shape();
        upperShape.moveTo(cabLeft, 2.34);
        upperShape.lineTo(cabRight, 2.34);
        for (let i = 0; i <= 20; i++) {
            const x = cabRight - (i / 20) * (cabRight - cabLeft);
            upperShape.lineTo(x, sampleInnerY(x) + 0.06);
        }
        upperShape.closePath();
        const upperGeo = new THREE.ExtrudeGeometry(upperShape, { depth: cabD, bevelEnabled: false });
        upperGeo.translate(0, 0, -cabD / 2);
        upperGeo.computeVertexNormals();
        // Normalize UVs cleanly across the cabin upper facade so travertine courses stay crisp
        const uvAttr = upperGeo.attributes.uv;
        const posAttr = upperGeo.attributes.position;
        for (let i = 0; i < posAttr.count; i++) {
            uvAttr.setXY(i, (posAttr.getX(i) - cabLeft) / cabW, (posAttr.getY(i) - 2.34) / 2.5);
        }
        uvAttr.needsUpdate = true;
        const cabUpper = new THREE.Mesh(upperGeo, stoneMat);
        cabUpper.castShadow = true;
        cabUpper.receiveShadow = true;
        cabinGroup.add(cabUpper);

        // Curved warm golden cove LED strip tucked along the exact arch soffit contour above the cabin (front & back)
        const covePts = [];
        for (let i = 0; i <= 16; i++) {
            const cxVal = cabLeft + 0.08 + (i / 16) * (cabW - 0.16);
            covePts.push(new THREE.Vector3(cxVal, sampleInnerY(cxVal) - 0.025, 0));
        }
        const coveCurve = new THREE.CatmullRomCurve3(covePts);
        const coveTubeGeo = new THREE.TubeGeometry(coveCurve, 20, 0.026, 6, false);
        [-cabD / 2 - 0.015, cabD / 2 + 0.015].forEach(cz => {
            const cove = new THREE.Mesh(coveTubeGeo, ledMat);
            cove.position.z = cz;
            cabinGroup.add(cove);
        });

        // Hollow illuminated guardroom interior (y = 0.96 .. 2.34)
        const floorMat = new THREE.MeshStandardMaterial({ color: toLin(0xb8a388), roughness: 0.72, fog: false });
        const intFloor = new THREE.Mesh(new THREE.BoxGeometry(cabW - 0.16, 0.06, cabD - 0.16), floorMat);
        intFloor.position.set(cabX, 0.97, 0);
        cabinGroup.add(intFloor);
        const intCeil = new THREE.Mesh(new THREE.BoxGeometry(cabW - 0.16, 0.06, cabD - 0.16), new THREE.MeshBasicMaterial({ color: 0xffe4a6, toneMapped: false, fog: false }));
        intCeil.position.set(cabX, 2.31, 0);
        cabinGroup.add(intCeil);
        // Right solid interior wall with warm backlit room backdrop texture (visible from front, side & rear!)
        const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.38, cabD - 0.12), stoneMat);
        rightWall.position.set(cabRight - 0.08, 1.65, 0);
        cabinGroup.add(rightWall);
        const intBackdropR = new THREE.Mesh(new THREE.PlaneGeometry(cabD - 0.22, 1.30), intWallMat);
        intBackdropR.rotation.y = -Math.PI / 2;
        intBackdropR.position.set(cabRight - 0.17, 1.65, 0);
        cabinGroup.add(intBackdropR);
        // Center partial interior partition (gives warm glowing depth from both front & back!)
        const intPart = new THREE.Mesh(new THREE.PlaneGeometry(cabW - 0.34, 1.30), intWallMat);
        intPart.position.set(cabX + 0.06, 1.65, 0);
        cabinGroup.add(intPart);
        const intPartBack = new THREE.Mesh(new THREE.PlaneGeometry(cabW - 0.34, 1.30), intWallMat);
        intPartBack.rotation.y = Math.PI;
        intPartBack.position.set(cabX + 0.06, 1.65, -0.01);
        cabinGroup.add(intPartBack);

        // Dark-walnut reception counter desk, monitor & tasteful security officer silhouette
        const desk = new THREE.Mesh(new THREE.BoxGeometry(cabW - 0.44, 0.08, cabD - 0.60), darkTrimMat);
        desk.position.set(cabX - 0.06, 1.18, 0);
        cabinGroup.add(desk);
        const monitorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.5, fog: false });
        const mon = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.04), monitorMat);
        mon.position.set(cabX - 0.42, 1.34, 0.52);
        cabinGroup.add(mon);
        // Officer seated behind desk (visible from both front & rear!)
        const shirtMat = new THREE.MeshStandardMaterial({ color: toLin(0x8aa8ce), roughness: 0.78, fog: false });
        const skinMat = new THREE.MeshStandardMaterial({ color: toLin(0xc89670), roughness: 0.72, fog: false });
        const hairMat = new THREE.MeshStandardMaterial({ color: 0x1e1916, roughness: 0.85, fog: false });
        const addOfficer = oz => {
            const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.24), shirtMat);
            torso.position.set(cabX + 0.28, 1.44, oz);
            cabinGroup.add(torso);
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), skinMat);
            head.position.set(cabX + 0.28, 1.82, oz);
            cabinGroup.add(head);
            const hair = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
            hair.position.set(cabX + 0.28, 1.84, oz);
            cabinGroup.add(hair);
        };
        addOfficer(0.46);
        addOfficer(-0.46);

        // Warm under-sill LED strip wrapping front, road-facing left, and back
        const sillLedFB = new THREE.BoxGeometry(cabW - 0.04, 0.045, 0.05);
        [cabD / 2 + 0.015, -cabD / 2 - 0.015].forEach(sz => {
            const sl = new THREE.Mesh(sillLedFB, ledMat);
            sl.position.set(cabX, 0.94, sz);
            cabinGroup.add(sl);
        });
        const sillLedL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, cabD), ledMat);
        sillLedL.position.set(cabLeft - 0.015, 0.94, 0);
        cabinGroup.add(sillLedL);

        // Corner wrap-around clear reflective glass (no center bar blocking view!)
        const winY = 1.65, winH = 1.38;
        const winGlassFront = new THREE.Mesh(new THREE.PlaneGeometry(cabW - 0.16, winH - 0.08), glassMat);
        winGlassFront.position.set(cabX, winY, cabD / 2 + 0.012);
        cabinGroup.add(winGlassFront);
        const winGlassBack = new THREE.Mesh(new THREE.PlaneGeometry(cabW - 0.16, winH - 0.08), glassMat);
        winGlassBack.rotation.y = Math.PI;
        winGlassBack.position.set(cabX, winY, -cabD / 2 - 0.012);
        cabinGroup.add(winGlassBack);
        const winGlassSide = new THREE.Mesh(new THREE.PlaneGeometry(cabD - 0.10, winH - 0.08), glassMat);
        winGlassSide.rotation.y = -Math.PI / 2;
        winGlassSide.position.set(cabLeft - 0.012, winY, 0);
        cabinGroup.add(winGlassSide);

        // Slim dark-bronze perimeter frame bars (corner post + jambs + head + sill)
        const addFrameBar = (w, h, d, x, y, z) => {
            const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bronzeMat);
            bar.position.set(x, y, z);
            cabinGroup.add(bar);
        };
        [cabD / 2 + 0.02, -cabD / 2 - 0.02].forEach(fz => {
            addFrameBar(cabW, 0.075, 0.08, cabX, winY + winH / 2, fz);
            addFrameBar(cabW, 0.075, 0.08, cabX, winY - winH / 2, fz);
            addFrameBar(0.075, winH + 0.04, 0.08, cabLeft + 0.02, winY, fz);
            addFrameBar(0.075, winH + 0.04, 0.08, cabRight - 0.04, winY, fz);
            // Exterior architectural wall sconce on right pilaster (with warm top/bottom LED glow)
            addFrameBar(0.11, 0.28, 0.10, cabRight - 0.16, 1.66, fz + Math.sign(fz) * 0.05);
            const scL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.08), ledMat);
            scL.position.set(cabRight - 0.16, 1.81, fz + Math.sign(fz) * 0.05);
            cabinGroup.add(scL);
            const scB = scL.clone(); scB.position.y = 1.51; cabinGroup.add(scB);
        });
        addFrameBar(0.08, 0.075, cabD, cabLeft + 0.01, winY + winH / 2, 0);
        addFrameBar(0.08, 0.075, cabD, cabLeft + 0.01, winY - winH / 2, 0);
        arch.add(cabinGroup);

        // Low travertine planter knee-wall anchoring the right arch shoulder cleanly to the perimeter wall
        const planterWall = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.60, 0.96), stoneMat);
        planterWall.position.set(7.35, 0.30, 0.52);
        planterWall.castShadow = true;
        planterWall.receiveShadow = true;
        arch.add(planterWall);
        const planterCap = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.07, 1.04), whiteMat);
        planterCap.position.set(7.35, 0.635, 0.52);
        arch.add(planterCap);
        const pMulch = new THREE.Mesh(
            new THREE.PlaneGeometry(1.50, 0.80),
            new THREE.MeshStandardMaterial({ map: mulchTex, normalMap: mulchNormal, roughnessMap: mulchRough, roughness: mulchRough ? 1.0 : 0.96, fog: false })
        );
        pMulch.rotation.x = -Math.PI / 2;
        pMulch.position.set(7.35, 0.61, 0.52);
        arch.add(pMulch);
        const pLeafMat = new THREE.MeshStandardMaterial({ map: foliageTex, normalMap: foliageNormal, roughnessMap: foliageRough, roughness: foliageRough ? 1.0 : 0.90, color: toLin(0x2f6d34), fog: false });
        const pFlowerMagenta = new THREE.MeshStandardMaterial({ color: toLin(0xa21caf), roughness: 0.62, fog: false });
        const pFlowerRed = new THREE.MeshStandardMaterial({ color: toLin(0xdc2626), roughness: 0.62, fog: false });
        [[6.76, 0.44, 0.32], [7.18, 0.64, 0.38], [7.62, 0.46, 0.34], [7.96, 0.56, 0.36], [7.02, 0.28, 0.28], [7.48, 0.26, 0.30]].forEach(([px, pz, rad], idx) => {
            const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), pLeafMat);
            bush.scale.set(1.18, 0.92, 1.06);
            bush.position.set(px, 0.68 + rad * 0.65, pz);
            arch.add(bush);
            const flMat = idx % 2 === 0 ? pFlowerMagenta : pFlowerRed;
            const fl = new THREE.Mesh(new THREE.DodecahedronGeometry(0.115, 0), flMat);
            fl.position.set(px + (idx % 2 === 0 ? -0.06 : 0.08), 0.72 + rad * 1.18, pz + 0.09);
            arch.add(fl);
            const fl2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.085, 0), flMat);
            fl2.position.set(px + 0.11, 0.68 + rad * 0.92, pz - 0.06);
            arch.add(fl2);
        });

        // 4. Dual Glossy Terracotta-Orange Boom Barrier Pedestals + Red/White Striped Arms
        const addBoomBarrier = (px, dir) => {
            const bGrp = new THREE.Group();
            bGrp.position.set(px, 0, 0.76);
            const ped = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.88, 0.28), orangePedMat);
            ped.position.y = 0.44;
            ped.castShadow = true;
            ped.receiveShadow = true;
            bGrp.add(ped);
            const band = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.06, 0.29), new THREE.MeshBasicMaterial({ color: 0xf8fafc, fog: false }));
            band.position.y = 0.14;
            bGrp.add(band);
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 16), steelMat);
            hub.rotation.x = Math.PI / 2;
            hub.position.set(0, 0.74, 0.12);
            bGrp.add(hub);
            // Welcoming open angle (~21°) clearing the 1.78m Fortuner cleanly underneath (>2.1m!)
            const armPivot = new THREE.Group();
            armPivot.position.set(0, 0.74, 0.15);
            armPivot.rotation.z = dir * 0.36;
            const armLen = 2.55;
            const arm = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.08, 0.055), boomMat);
            arm.position.set(dir * (armLen / 2 - 0.08), 0, 0);
            arm.castShadow = true;
            armPivot.add(arm);
            bGrp.add(armPivot);
            arch.add(bGrp);
        };
        addBoomBarrier(-3.02, 1);
        addBoomBarrier(2.48, -1);

        // 5. Integrated Entrance Threshold: Speed Breaker, White Zebra Bars & Cobalt-Blue/White Kerbs
        const sbMat = new THREE.MeshStandardMaterial({
            map: speedBreakerTex, normalMap: sbNormal, normalScale: new THREE.Vector2(0.8, 0.8),
            roughnessMap: sbRough, roughness: sbRough ? 1.0 : 0.78,
            metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, fog: false
        });
        const speedBreaker = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.05, 0.42), sbMat);
        speedBreaker.position.set(-0.28, 0.032, 0.92);
        speedBreaker.receiveShadow = true;
        arch.add(speedBreaker);

        const zebraMat = new THREE.MeshStandardMaterial({
            color: toLin(0xf0eee8), roughness: 0.72, metalness: 0.0,
            polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10, fog: false
        });
        for (let i = 0; i < 6; i++) {
            const zx = -2.12 + i * 0.84;
            const bar = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.014, 1.15), zebraMat);
            bar.position.set(zx, 0.018, 1.85);
            bar.receiveShadow = true;
            arch.add(bar);
        }

        const kerbBlueMat = new THREE.MeshStandardMaterial({ color: toLin(0x1663c7), roughness: 0.58, metalness: 0.04, envMapIntensity: 0.35, fog: false });
        const kerbWhiteMat = new THREE.MeshStandardMaterial({ color: toLin(0xf1f5f9), roughness: 0.62, metalness: 0.02, envMapIntensity: 0.35, fog: false });
        [-2.74, 2.18].forEach(kx => {
            for (let k = 0; k < 8; k++) {
                const seg = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.14, 0.52), k % 2 === 0 ? kerbBlueMat : kerbWhiteMat);
                seg.position.set(kx, 0.075, -0.75 + k * 0.54);
                seg.receiveShadow = true;
                arch.add(seg);
            }
        });

        // 6. Flush 3D Dimensional ASPIREALTY Channel Letters seated near front & rear roof bevel edges (zero lip clipping!)
        const brandGroup = new THREE.Group();
        brandGroup.name = 'ArchAspirealtySign';
        const signW = 4.15, signH = 0.76, signX = -0.62;
        const bridgeTopY = Math.max(
            ...outerPts.filter(([px]) => px >= signX - signW / 2 && px <= signX + signW / 2).map(([, py]) => py)
        ) + 0.04; // include outerShell 0.04 bevel height
        // Brand canvas baseline is at 266/320 from top (= 0.16875 from bottom); clear front lip from eye level!
        const signY = bridgeTopY + signH * (0.5 - 0.16875) + 0.032;
        const faceMat = new THREE.MeshBasicMaterial({
            map: brandTex, transparent: true, alphaTest: 0.25, side: THREE.FrontSide, fog: false, toneMapped: false
        });
        const depthMat = new THREE.MeshBasicMaterial({
            map: brandTex, color: 0x061a44, transparent: true, alphaTest: 0.25, side: THREE.FrontSide, fog: false, toneMapped: false
        });
        // Mount 3D-extruded channel letters cleanly at BOTH front & rear outer edges (rotated to face outward!)
        [1.48, -1.48].forEach(baseZ => {
            const outDir = baseZ > 0 ? 1 : -1;
            [-0.03, 0.0, 0.03].forEach(dz => {
                const slice = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), depthMat);
                if (outDir < 0) slice.rotation.y = Math.PI;
                slice.position.set(signX, signY, baseZ + outDir * (0.015 + dz));
                brandGroup.add(slice);
            });
            const face = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), faceMat);
            if (outDir < 0) face.rotation.y = Math.PI;
            face.position.set(signX, signY, baseZ + outDir * 0.060);
            brandGroup.add(face);
        });
        arch.add(brandGroup);

        // 7. Prominent Official AVATAR 3 Emblem centered cleanly inside the travertine cabin facade
        const logoLoader = new THREE.TextureLoader();
        logoLoader.load('assets/avatar3-schematic-logo.png', tex => {
            tex.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
            if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
            const logoMat = new THREE.MeshBasicMaterial({
                map: tex, transparent: true, alphaTest: 0.04, side: THREE.FrontSide, fog: false, toneMapped: false
            });
            const shadowMat = new THREE.MeshBasicMaterial({
                map: tex, color: 0x3b2612, transparent: true, opacity: 0.26, alphaTest: 0.06, side: THREE.FrontSide, depthWrite: false, fog: false
            });
            const logoW = 1.72, logoH = 1.72;
            const logoY = 3.44;

            const shFront = new THREE.Mesh(new THREE.PlaneGeometry(logoW, logoH), shadowMat);
            shFront.position.set(cabX + 0.025, logoY - 0.025, cabD / 2 + 0.020);
            cabinGroup.add(shFront);
            const logoFront = new THREE.Mesh(new THREE.PlaneGeometry(logoW, logoH), logoMat);
            logoFront.position.set(cabX, logoY, cabD / 2 + 0.045);
            logoFront.name = 'ArchAvatar3LogoFront';
            cabinGroup.add(logoFront);

            const shBack = new THREE.Mesh(new THREE.PlaneGeometry(logoW, logoH), shadowMat);
            shBack.rotation.y = Math.PI;
            shBack.position.set(cabX - 0.025, logoY - 0.025, -cabD / 2 - 0.020);
            cabinGroup.add(shBack);
            const logoBack = new THREE.Mesh(new THREE.PlaneGeometry(logoW, logoH), logoMat);
            logoBack.rotation.y = Math.PI;
            logoBack.position.set(cabX, logoY, -cabD / 2 - 0.045);
            logoBack.name = 'ArchAvatar3LogoBack';
            cabinGroup.add(logoBack);
        });

        // Position centered cleanly on the perimeter gate midpoint across the Diagonal East Entrance Avenue
        const diagX = 89.2;
        const diagZ = -5.18;
        const diagYaw = Math.atan2(24.71, 48.0);
        const ux = Math.cos(diagYaw), uz = -Math.sin(diagYaw);
        arch.position.set(diagX, 0.05, diagZ);
        arch.rotation.y = Math.atan2(ux, uz);
        // True architectural scale (0.66 -> 15.6m span, 6.94m peak height, 9.6m clear road opening)
        const sxInv = 1 / Math.max(calibration.width, 0.01);
        const szInv = 1 / Math.max(calibration.depth, 0.01);
        arch.scale.set(0.66 * sxInv, 0.66, 0.66 * szInv);
        layoutWorldGroup.add(arch);
        if (renderer) renderer.shadowMap.needsUpdate = true;
    }

    const isClubhousePlot = plotNo => String(plotNo).trim() === '6';

    /**
     * Synthesize high-detail PBR texture library for the 1:1 Avatar 3 Clubhouse on Plot No. 6
     * matching the supplied architectural elevation render.
     */
    function createClubhouseTextures() {
        const maxAniso = Math.min(16, renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
        const rand = s => { const x = Math.sin(s * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
        const wrapTex = (cvs, rx = 1, ry = 1) => {
            const t = new THREE.CanvasTexture(cvs);
            t.wrapS = THREE.RepeatWrapping;
            t.wrapT = THREE.RepeatWrapping;
            t.repeat.set(rx, ry);
            t.anisotropy = maxAniso;
            t.minFilter = THREE.LinearMipmapLinearFilter;
            t.magFilter = THREE.LinearFilter;
            t.generateMipmaps = true;
            if (THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
            t.needsUpdate = true;
            return t;
        };

        // 1. Stacked natural split-face ledgestone (Ground Left Wing)
        const lsCvs = document.createElement('canvas'); lsCvs.width = 512; lsCvs.height = 512;
        const lctx = lsCvs.getContext('2d');
        lctx.fillStyle = '#4e4235'; lctx.fillRect(0, 0, 512, 512);
        const lsTones = ['#b9a48a', '#9c866c', '#cbb79e', '#8c775d', '#a9957b', '#d4c3aa'];
        let ly = 0;
        for (let row = 0; ly < 512; row++) {
            const rh = 18 + Math.round(rand(row * 7.1) * 18);
            let lx = -Math.round(rand(row * 3.9) * 44);
            for (let col = 0; lx < 512; col++) {
                const cw = 48 + Math.round(rand(row * 31 + col * 11.7) * 68);
                lctx.fillStyle = lsTones[(row * 5 + col * 3) % lsTones.length];
                lctx.fillRect(lx + 2, ly + 2, cw - 3, rh - 3);
                lctx.fillStyle = 'rgba(255,248,236,0.22)';
                lctx.fillRect(lx + 2, ly + 2, cw - 3, 2.5);
                lctx.fillStyle = 'rgba(42,32,22,0.30)';
                lctx.fillRect(lx + 2, ly + rh - 4, cw - 3, 2.5);
                lx += cw;
            }
            ly += rh;
        }
        for (let i = 0; i < 4500; i++) {
            lctx.fillStyle = i % 2 ? 'rgba(255,245,230,0.08)' : 'rgba(45,35,24,0.09)';
            lctx.fillRect(rand(i * 2.1) * 512, rand(i * 4.3) * 512, 2, 2);
        }
        const ledgeTex = wrapTex(lsCvs, 1.4, 1.2);
        const ledgePBR = derivePBRMaps(lsCvs, { maxSize: 512, normalStrength: 3.8, minRough: 0.64, maxRough: 0.96, repeat: ledgeTex.repeat });

        // 2. Polished grey-taupe veined Emperador marble (Ground Right Entrance Bay)
        const mbCvs = document.createElement('canvas'); mbCvs.width = 512; mbCvs.height = 512;
        const mctx = mbCvs.getContext('2d');
        const mg = mctx.createLinearGradient(0, 0, 512, 512);
        mg.addColorStop(0.0, '#857d76'); mg.addColorStop(0.45, '#736c66'); mg.addColorStop(0.8, '#8d847c'); mg.addColorStop(1.0, '#6a635d');
        mctx.fillStyle = mg; mctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 160; i++) {
            const cx = rand(i * 5.3) * 512, cy = rand(i * 9.7) * 512, r = 20 + rand(i * 1.9) * 54;
            mctx.fillStyle = i % 2 ? 'rgba(182,175,168,0.06)' : 'rgba(62,56,50,0.08)';
            mctx.beginPath(); mctx.arc(cx, cy, r, 0, Math.PI * 2); mctx.fill();
        }
        for (let v = 0; v < 26; v++) {
            mctx.strokeStyle = v % 3 === 0 ? 'rgba(242,238,232,0.52)' : 'rgba(218,210,198,0.28)';
            mctx.lineWidth = v % 4 === 0 ? 2.6 : 1.3;
            mctx.beginPath();
            let vx = rand(v * 11.3) * 512, vy = rand(v * 17.7) * 512;
            mctx.moveTo(vx, vy);
            for (let s = 0; s < 10; s++) {
                vx += (rand(v * 23 + s * 3.1) - 0.35) * 68;
                vy += (rand(v * 19 + s * 7.3) - 0.25) * 64;
                mctx.lineTo(vx, vy);
            }
            mctx.stroke();
        }
        const marbleTex = wrapTex(mbCvs, 1, 1);
        const marblePBR = derivePBRMaps(mbCvs, { maxSize: 512, normalStrength: 1.4, minRough: 0.16, maxRough: 0.38, repeat: marbleTex.repeat });

        // 3. Carved grand double teak entrance door (concentric medallion + brass twin handles)
        const drCvs = document.createElement('canvas'); drCvs.width = 512; drCvs.height = 512;
        const dctx = drCvs.getContext('2d');
        dctx.fillStyle = '#5c2c12'; dctx.fillRect(0, 0, 512, 512);
        [0, 256].forEach(ox => {
            const dg = dctx.createLinearGradient(ox, 0, ox + 256, 0);
            dg.addColorStop(0.0, '#7c3f1a'); dg.addColorStop(0.5, '#9d5324'); dg.addColorStop(1.0, '#733816');
            dctx.fillStyle = dg; dctx.fillRect(ox + 10, 12, 236, 488);
            for (let g = 0; g < 60; g++) {
                dctx.fillStyle = g % 2 ? 'rgba(55,22,8,0.14)' : 'rgba(215,140,80,0.10)';
                dctx.fillRect(ox + 14 + (g * 3.8), 12, 2, 488);
            }
            dctx.strokeStyle = '#47200c'; dctx.lineWidth = 6;
            dctx.strokeRect(ox + 34, 34, 188, 118);
            dctx.strokeRect(ox + 34, 174, 188, 170);
            dctx.strokeRect(ox + 34, 366, 188, 114);
            dctx.strokeStyle = 'rgba(235,175,120,0.28)'; dctx.lineWidth = 2.5;
            dctx.strokeRect(ox + 42, 42, 172, 102);
            dctx.strokeRect(ox + 42, 374, 172, 98);
        });
        // Concentric circular carved medallion across center meeting stile
        [98, 72, 46].forEach((r, idx) => {
            dctx.strokeStyle = idx % 2 === 0 ? '#3d1c0a' : '#c8844c';
            dctx.lineWidth = idx === 0 ? 10 : 5;
            dctx.beginPath(); dctx.arc(256, 259, r, 0, Math.PI * 2); dctx.stroke();
        });
        dctx.fillStyle = '#361707'; dctx.fillRect(252, 0, 8, 512);
        // Twin brushed-brass handles
        dctx.fillStyle = '#e6c57a';
        dctx.fillRect(226, 232, 12, 58);
        dctx.fillRect(274, 232, 12, 58);
        const doorTex = wrapTex(drCvs, 1, 1);
        const doorPBR = derivePBRMaps(drCvs, { maxSize: 512, normalStrength: 3.0, minRough: 0.28, maxRough: 0.62 });

        // 4. Mocha-taupe architectural exterior stucco
        const mtCvs = document.createElement('canvas'); mtCvs.width = 512; mtCvs.height = 512;
        const mtCtx = mtCvs.getContext('2d');
        mtCtx.fillStyle = '#8b7765'; mtCtx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 8500; i++) {
            const v = i % 2 === 0 ? 225 : 70;
            mtCtx.fillStyle = `rgba(${v},${v - 10},${v - 20},${(0.03 + rand(i * 3.1) * 0.055).toFixed(3)})`;
            mtCtx.fillRect(rand(i * 1.9) * 512, rand(i * 2.7) * 512, 2, 2);
        }
        const mochaTex = wrapTex(mtCvs, 2, 2);
        const mochaPBR = derivePBRMaps(mtCvs, { maxSize: 512, normalStrength: 2.2, minRough: 0.62, maxRough: 0.90, repeat: mochaTex.repeat });

        // 5. Golden-teak ribbed wood soffit & vertical louver slats
        const twCvs = document.createElement('canvas'); twCvs.width = 512; twCvs.height = 512;
        const tctx = twCvs.getContext('2d');
        tctx.fillStyle = '#2d1607'; tctx.fillRect(0, 0, 512, 512);
        const slats = 16, sh = 512 / slats;
        for (let i = 0; i < slats; i++) {
            const y = i * sh, d = ((i * 5) % 5) - 2;
            tctx.fillStyle = `rgb(${182 + d * 8},${118 + d * 6},${66 + d * 4})`;
            tctx.fillRect(0, y + 3, 512, sh - 6);
            tctx.fillStyle = 'rgba(255,222,175,0.22)'; tctx.fillRect(0, y + 3, 512, 2);
            for (let g = 0; g < 6; g++) {
                tctx.fillStyle = `rgba(60,28,10,${(0.10 + (g % 2) * 0.07).toFixed(2)})`;
                tctx.fillRect(0, y + 6 + g * 4, 512, 1.3);
            }
        }
        const teakTex = wrapTex(twCvs, 2, 1);
        const teakPBR = derivePBRMaps(twCvs, { maxSize: 512, normalStrength: 3.4, minRough: 0.42, maxRough: 0.86, repeat: teakTex.repeat });

        // 6. Azure mosaic pool tiles & caustic water
        const plCvs = document.createElement('canvas'); plCvs.width = 512; plCvs.height = 512;
        const pctx = plCvs.getContext('2d');
        const pg = pctx.createLinearGradient(0, 0, 512, 512);
        pg.addColorStop(0.0, '#0ea5d9'); pg.addColorStop(0.5, '#1982b8'); pg.addColorStop(1.0, '#0b6ea0');
        pctx.fillStyle = pg; pctx.fillRect(0, 0, 512, 512);
        for (let y = 0; y < 512; y += 32) {
            for (let x = 0; x < 512; x += 32) {
                const shift = (rand(x * 1.3 + y * 2.7) - 0.5) * 28;
                pctx.fillStyle = `rgba(${Math.round(35 + shift)},${Math.round(145 + shift)},${Math.round(215 + shift)},0.28)`;
                pctx.fillRect(x + 2, y + 2, 28, 28);
            }
        }
        pctx.strokeStyle = 'rgba(215,248,255,0.34)';
        for (let i = 0; i < 42; i++) {
            const cx = rand(i * 4.7) * 512, cy = rand(i * 8.3) * 512, r = 18 + rand(i * 1.7) * 44;
            pctx.lineWidth = 2.0 + (i % 2);
            pctx.beginPath(); pctx.arc(cx, cy, r, rand(i) * 4, rand(i) * 4 + 2.1); pctx.stroke();
        }
        const poolTex = wrapTex(plCvs, 2, 2);
        const poolPBR = derivePBRMaps(plCvs, { maxSize: 512, normalStrength: 2.2, minRough: 0.03, maxRough: 0.12, repeat: poolTex.repeat });

        // 7. Purple-and-white striped octagonal patio umbrella canvas
        const umCvs = document.createElement('canvas'); umCvs.width = 512; umCvs.height = 512;
        const uctx = umCvs.getContext('2d');
        const stripes = 16;
        for (let i = 0; i < stripes; i++) {
            const a0 = (i / stripes) * Math.PI * 2;
            const a1 = ((i + 1) / stripes) * Math.PI * 2;
            uctx.fillStyle = i % 2 === 0 ? '#5b3e7c' : '#f4f2f7';
            uctx.beginPath(); uctx.moveTo(256, 256); uctx.arc(256, 256, 360, a0, a1); uctx.closePath(); uctx.fill();
        }
        const umbTex = new THREE.CanvasTexture(umCvs);
        umbTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) umbTex.encoding = THREE.sRGBEncoding;

        // 8. High-DPI "Clubhouse" navy-blue script/italic channel-letter texture
        const snCvs = document.createElement('canvas'); snCvs.width = 1024; snCvs.height = 256;
        const sctx = snCvs.getContext('2d');
        sctx.clearRect(0, 0, 1024, 256);
        sctx.font = 'italic bold 168px Georgia, "Palatino Linotype", "Times New Roman", serif';
        sctx.textAlign = 'center'; sctx.textBaseline = 'middle';
        sctx.fillStyle = '#0f397a';
        sctx.fillText('Clubhouse', 512, 134);
        const signTex = new THREE.CanvasTexture(snCvs);
        signTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) signTex.encoding = THREE.sRGBEncoding;

        // 9. Warm softly backlit luxury interior backdrop behind curtain glazing
        const ciCvs = document.createElement('canvas'); ciCvs.width = 256; ciCvs.height = 256;
        const cctx = ciCvs.getContext('2d');
        const cg = cctx.createLinearGradient(0, 0, 0, 256);
        cg.addColorStop(0.0, '#cfe0eb'); cg.addColorStop(0.42, '#9db8c8'); cg.addColorStop(0.70, '#728998'); cg.addColorStop(1.0, '#4f5d64');
        cctx.fillStyle = cg; cctx.fillRect(0, 0, 256, 256);
        cctx.fillStyle = 'rgba(255,230,185,0.22)';
        cctx.fillRect(36, 48, 184, 70);
        cctx.fillStyle = 'rgba(255,244,214,0.40)';
        cctx.beginPath(); cctx.arc(82, 34, 16, 0, Math.PI * 2); cctx.fill();
        cctx.beginPath(); cctx.arc(174, 34, 16, 0, Math.PI * 2); cctx.fill();
        const interiorGlassTex = wrapTex(ciCvs, 1, 1);

        // White horizontal grooved cladding strip (beside right entrance marble bay)
        const grCvs = document.createElement('canvas'); grCvs.width = 256; grCvs.height = 256;
        const gctx = grCvs.getContext('2d');
        gctx.fillStyle = '#f2efe9'; gctx.fillRect(0, 0, 256, 256);
        for (let y = 0; y < 256; y += 22) {
            gctx.fillStyle = 'rgba(110,104,94,0.34)'; gctx.fillRect(0, y, 256, 3);
        }
        const grooveTex = wrapTex(grCvs, 1, 1);
        const groovePBR = derivePBRMaps(grCvs, { maxSize: 256, normalStrength: 2.8, minRough: 0.62, maxRough: 0.90 });

        // 10. Crisp feathery alpha-cutout tropical palm frond CanvasTexture (14-frond lush crowns!)
        const frCvs = document.createElement('canvas'); frCvs.width = 256; frCvs.height = 512;
        const fctx = frCvs.getContext('2d');
        fctx.clearRect(0, 0, 256, 512);
        // Central tapering green-olive rachis (stem)
        fctx.strokeStyle = '#3f621f';
        fctx.lineWidth = 7;
        fctx.beginPath(); fctx.moveTo(128, 512); fctx.lineTo(128, 18); fctx.stroke();
        // 28 pairs of crisp tapered arching leaflets along both sides
        for (let i = 0; i < 28; i++) {
            const t = i / 27;
            const sy = 492 - t * 462;
            const span = Math.sin(Math.pow(t, 0.72) * Math.PI) * 116 + 12 * (1 - t);
            const gVal = Math.round(92 + t * 52 + (i % 2) * 14);
            const rVal = Math.round(38 + t * 26);
            const bVal = Math.round(24 + t * 14);
            fctx.fillStyle = `rgb(${rVal},${gVal},${bVal})`;
            [-1, 1].forEach(side => {
                fctx.beginPath();
                fctx.moveTo(128, sy + 4);
                fctx.quadraticCurveTo(128 + side * span * 0.55, sy - 14 - t * 10, 128 + side * span, sy - 2 - t * 18);
                fctx.quadraticCurveTo(128 + side * span * 0.50, sy - 3 - t * 4, 128, sy - 5);
                fctx.closePath();
                fctx.fill();
            });
        }
        const palmFrondTex = new THREE.CanvasTexture(frCvs);
        palmFrondTex.anisotropy = maxAniso;
        if (THREE.sRGBEncoding) palmFrondTex.encoding = THREE.sRGBEncoding;

        // 11. Ringed weathered coconut palm trunk texture (256x256)
        const ptCvs = document.createElement('canvas'); ptCvs.width = 256; ptCvs.height = 256;
        const ptCtx = ptCvs.getContext('2d');
        ptCtx.fillStyle = '#756657'; ptCtx.fillRect(0, 0, 256, 256);
        for (let y = 0; y < 256; y += 16) {
            ptCtx.fillStyle = y % 32 === 0 ? 'rgba(54,44,35,0.45)' : 'rgba(150,136,120,0.22)';
            ptCtx.fillRect(0, y, 256, 6);
            ptCtx.fillStyle = 'rgba(40,30,22,0.32)';
            ptCtx.fillRect(0, y + 6, 256, 2);
        }
        const palmTrunkTex = wrapTex(ptCvs, 1, 5);
        const palmTrunkPBR = derivePBRMaps(ptCvs, { maxSize: 256, normalStrength: 2.8, minRough: 0.78, maxRough: 0.96, repeat: palmTrunkTex.repeat });

        return {
            ledgeTex, ledgeNormal: ledgePBR.normalMap, ledgeRough: ledgePBR.roughnessMap,
            marbleTex, marbleNormal: marblePBR.normalMap, marbleRough: marblePBR.roughnessMap,
            doorTex, doorNormal: doorPBR.normalMap, doorRough: doorPBR.roughnessMap,
            mochaTex, mochaNormal: mochaPBR.normalMap, mochaRough: mochaPBR.roughnessMap,
            teakTex, teakNormal: teakPBR.normalMap, teakRough: teakPBR.roughnessMap,
            poolTex, poolNormal: poolPBR.normalMap,
            grooveTex, grooveNormal: groovePBR.normalMap, grooveRough: groovePBR.roughnessMap,
            palmTrunkTex, palmTrunkNormal: palmTrunkPBR.normalMap, palmTrunkRough: palmTrunkPBR.roughnessMap,
            umbTex, signTex, interiorGlassTex, palmFrondTex
        };
    }

    /**
     * Build the 1:1 3D Avatar 3 Clubhouse & Pool Resort Compound strictly inside Plot No. 6.
     * Local coordinate frame: 1 unit = 1.00 real-world meter (isotropic via metricPropMatrix).
     * +Z faces NW toward the Diagonal Entrance Boulevard, -X toward Plot 5, +X toward V7 road.
     */
    function setupPlot6Clubhouse() {
        if (!layoutWorldGroup || !plotGroups['6']) return;
        const old = layoutWorldGroup.getObjectByName('Avatar3Clubhouse');
        if (old) layoutWorldGroup.remove(old);

        const tex = createClubhouseTextures();
        const { stuccoTex, stuccoNormal, stuccoRough, graniteTex, graniteNormal, graniteRough, foliageTex, foliageNormal, foliageRough } = getArchitecturalTextures();
        const { paverTex, paverNormal, paverRough } = getParkTextures();
        const toLin = hex => {
            const c = new THREE.Color(hex);
            if (THREE.sRGBEncoding && c.convertSRGBToLinear) c.convertSRGBToLinear();
            return c;
        };

        // Shared 3-map PBR materials tuned to the reference render
        const whiteMat = new THREE.MeshStandardMaterial({
            map: stuccoTex, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.55, 0.55),
            roughnessMap: stuccoRough, roughness: stuccoRough ? 1.0 : 0.66,
            color: toLin(0xf4f1ea), metalness: 0.02, envMapIntensity: 0.44, fog: false
        });
        const mochaMat = new THREE.MeshStandardMaterial({
            map: tex.mochaTex, normalMap: tex.mochaNormal, normalScale: new THREE.Vector2(0.75, 0.75),
            roughnessMap: tex.mochaRough, roughness: tex.mochaRough ? 1.0 : 0.76,
            color: 0xffffff, metalness: 0.02, envMapIntensity: 0.36, fog: false
        });
        const taupeLightMat = new THREE.MeshStandardMaterial({
            map: stuccoTex, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.55, 0.55),
            roughnessMap: stuccoRough, roughness: stuccoRough ? 1.0 : 0.74,
            color: toLin(0xa89786), metalness: 0.02, envMapIntensity: 0.36, fog: false
        });
        const ledgestoneMat = new THREE.MeshStandardMaterial({
            map: tex.ledgeTex, normalMap: tex.ledgeNormal, normalScale: new THREE.Vector2(1.3, 1.3),
            roughnessMap: tex.ledgeRough, roughness: tex.ledgeRough ? 1.0 : 0.88,
            color: 0xffffff, metalness: 0.0, envMapIntensity: 0.32, fog: false
        });
        const marbleMat = new THREE.MeshStandardMaterial({
            map: tex.marbleTex, normalMap: tex.marbleNormal, normalScale: new THREE.Vector2(0.45, 0.45),
            roughnessMap: tex.marbleRough, roughness: tex.marbleRough ? 1.0 : 0.24,
            color: 0xffffff, metalness: 0.08, envMapIntensity: 0.78, fog: false
        });
        const grooveMat = new THREE.MeshStandardMaterial({
            map: tex.grooveTex, normalMap: tex.grooveNormal, normalScale: new THREE.Vector2(0.9, 0.9),
            roughnessMap: tex.grooveRough, roughness: tex.grooveRough ? 1.0 : 0.72,
            color: 0xffffff, metalness: 0.0, envMapIntensity: 0.34, fog: false
        });
        const teakMat = new THREE.MeshStandardMaterial({
            map: tex.teakTex, normalMap: tex.teakNormal, normalScale: new THREE.Vector2(1.15, 1.15),
            roughnessMap: tex.teakRough, roughness: tex.teakRough ? 1.0 : 0.58,
            color: 0xffffff, emissive: toLin(0x5c2e0c), emissiveMap: tex.teakTex, emissiveIntensity: 0.28,
            metalness: 0.04, envMapIntensity: 0.46, fog: false
        });
        const doorMat = new THREE.MeshStandardMaterial({
            map: tex.doorTex, normalMap: tex.doorNormal, normalScale: new THREE.Vector2(1.05, 1.05),
            roughnessMap: tex.doorRough, roughness: tex.doorRough ? 1.0 : 0.46,
            color: 0xffffff, metalness: 0.08, envMapIntensity: 0.58, fog: false
        });
        const curtainGlassMat = new THREE.MeshStandardMaterial({
            map: tex.interiorGlassTex, color: toLin(0xdaf0fb),
            roughness: 0.06, metalness: 0.55, envMapIntensity: 1.50,
            side: THREE.FrontSide, fog: false
        });
        const railGlassMat = new THREE.MeshStandardMaterial({
            color: toLin(0x8ec5dc), roughness: 0.05, metalness: 0.38, envMapIntensity: 1.40,
            transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide, fog: false
        });
        const steelMat = new THREE.MeshStandardMaterial({
            color: toLin(0xdce2e8), roughness: 0.20, metalness: 0.88, envMapIntensity: 1.25, fog: false
        });
        const darkFrameMat = new THREE.MeshStandardMaterial({
            color: toLin(0x3a4048), roughness: 0.38, metalness: 0.55, envMapIntensity: 0.72, fog: false
        });
        const graniteStepMat = new THREE.MeshStandardMaterial({
            map: graniteTex, normalMap: graniteNormal, normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: graniteRough, roughness: graniteRough ? 1.0 : 0.65,
            color: toLin(0x4b515a), metalness: 0.08, envMapIntensity: 0.42, fog: false
        });
        const deckMat = new THREE.MeshStandardMaterial({
            map: paverTex, normalMap: paverNormal, normalScale: new THREE.Vector2(0.90, 0.90),
            roughnessMap: paverRough, roughness: paverRough ? 1.0 : 0.80,
            color: toLin(0xe8decb), metalness: 0.0, envMapIntensity: 0.32, fog: false
        });
        const charcoalPaverMat = new THREE.MeshStandardMaterial({
            map: paverTex, normalMap: paverNormal, normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap: paverRough, roughness: paverRough ? 1.0 : 0.82,
            color: toLin(0x6d747e), metalness: 0.02, envMapIntensity: 0.30, fog: false
        });
        const creamWallMat = new THREE.MeshStandardMaterial({
            map: stuccoTex, normalMap: stuccoNormal, normalScale: new THREE.Vector2(0.55, 0.55),
            roughnessMap: stuccoRough, roughness: stuccoRough ? 1.0 : 0.72,
            color: toLin(0xede0cb), metalness: 0.0, envMapIntensity: 0.32, fog: false
        });
        const poolWaterMat = new THREE.MeshStandardMaterial({
            map: tex.poolTex, normalMap: tex.poolNormal, normalScale: new THREE.Vector2(0.65, 0.65),
            color: toLin(0xd4f4ff), roughness: 0.04, metalness: 0.14, envMapIntensity: 1.55,
            transparent: true, opacity: 0.94, side: THREE.DoubleSide, fog: false
        });
        const poolTileMat = new THREE.MeshStandardMaterial({
            map: tex.poolTex, color: toLin(0x1f7ec0), roughness: 0.25, metalness: 0.08, envMapIntensity: 0.75, fog: false
        });
        const warmLedMat = new THREE.MeshStandardMaterial({
            color: 0xfff8dc, emissive: 0xffd782, emissiveIntensity: 0.85, roughness: 0.2, toneMapped: false, fog: false
        });
        streetLightEmissiveMaterials.push(warmLedMat);
        const umbMat = new THREE.MeshStandardMaterial({
            map: tex.umbTex, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.24, side: THREE.DoubleSide, fog: false
        });
        const navyMat = new THREE.MeshStandardMaterial({ color: toLin(0x1c2b48), roughness: 0.78, fog: false });
        // Lift colors so multiplied foliageTex yields vibrant sunlit crimson-burgundy, plum-purple & lush green (zero muddy black!)
        const leafGreenMat = new THREE.MeshStandardMaterial({
            map: foliageTex, normalMap: foliageNormal, roughnessMap: foliageRough, roughness: foliageRough ? 1.0 : 0.86,
            color: toLin(0x7ac766), envMapIntensity: 0.28, fog: false
        });
        const leafBurgundyMat = new THREE.MeshStandardMaterial({
            normalMap: foliageNormal, roughnessMap: foliageRough, roughness: foliageRough ? 1.0 : 0.82,
            color: toLin(0x9e2240), envMapIntensity: 0.28, fog: false
        });
        const leafPurpleMat = new THREE.MeshStandardMaterial({
            normalMap: foliageNormal, roughnessMap: foliageRough, roughness: foliageRough ? 1.0 : 0.82,
            color: toLin(0x883a8c), envMapIntensity: 0.28, fog: false
        });
        const flowerWhiteMat = new THREE.MeshStandardMaterial({ color: toLin(0xf8fafc), roughness: 0.65, fog: false });
        const flowerYellowMat = new THREE.MeshStandardMaterial({ color: toLin(0xeab308), roughness: 0.62, fog: false });

        const ch = new THREE.Group();
        ch.name = 'Avatar3Clubhouse';
        // Anchor strictly inside Plot 6 polygon, facing NW toward Diagonal Entrance Boulevard (1 unit = 1 real meter!)
        const yaw = roadFacingYaw(plotGroups['6'], { plot_no: '6' });
        ch.matrixAutoUpdate = false;
        ch.matrix.copy(metricPropMatrix(new THREE.Vector3(47.65, 0.045, 26.65), yaw, 1 / calibration.scale));

        const addBox = (parent, w, h, d, x, y, z, mat, cast = true, rx = 0, ry = 0, rz = 0) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
            m.position.set(x, y, z);
            if (rx || ry || rz) m.rotation.set(rx, ry, rz);
            m.castShadow = cast;
            m.receiveShadow = true;
            parent.add(m);
            return m;
        };

        const addExtrudedRibbon = (ptsOuter, ptsInner, depth, zCenter, mat, bevel = 0.04, cast = true) => {
            const shape = new THREE.Shape();
            shape.moveTo(ptsOuter[0][0], ptsOuter[0][1]);
            for (let i = 1; i < ptsOuter.length; i++) shape.lineTo(ptsOuter[i][0], ptsOuter[i][1]);
            for (let i = ptsInner.length - 1; i >= 0; i--) shape.lineTo(ptsInner[i][0], ptsInner[i][1]);
            shape.closePath();
            const geo = new THREE.ExtrudeGeometry(shape, {
                depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 24
            });
            geo.translate(0, 0, -depth / 2);
            geo.computeVertexNormals();
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.z = zCenter;
            mesh.castShadow = cast;
            mesh.receiveShadow = true;
            ch.add(mesh);
            return mesh;
        };

        const addFramedWindow = (x, y, z, w, h, rotY = 0) => {
            const wg = new THREE.Group();
            wg.position.set(x, y, z);
            wg.rotation.y = rotY;
            addBox(wg, w + 0.16, h + 0.16, 0.10, 0, 0, 0, whiteMat, false);
            addBox(wg, w, h, 0.12, 0, 0, 0.01, curtainGlassMat, false);
            addBox(wg, 0.05, h, 0.14, 0, 0, 0.02, darkFrameMat, false);
            ch.add(wg);
        };

        const addGlassRailing = (x0, z0, x1, z1, yBase, h = 0.94) => {
            const dx = x1 - x0, dz = z1 - z0;
            const len = Math.hypot(dx, dz);
            if (len < 0.1) return;
            const angle = Math.atan2(-dz, dx);
            const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
            const rg = new THREE.Group();
            rg.position.set(mx, yBase, mz);
            rg.rotation.y = angle;
            const panel = new THREE.Mesh(new THREE.BoxGeometry(len, h - 0.08, 0.035), railGlassMat);
            panel.position.y = (h - 0.08) / 2 + 0.04;
            rg.add(panel);
            addBox(rg, len + 0.06, 0.05, 0.065, 0, h, 0, steelMat, false);
            const posts = Math.max(2, Math.round(len / 1.5) + 1);
            for (let i = 0; i < posts; i++) {
                const px = -len / 2 + (i / (posts - 1)) * len;
                addBox(rg, 0.045, h, 0.045, px, h / 2, 0, steelMat, false);
            }
            ch.add(rg);
        };

        const addCurvedGlassRailing = (cx, cz, radius, yBase, aStart, aEnd, h = 0.94, segs = 14) => {
            const geo = new THREE.CylinderGeometry(radius, radius, h - 0.08, segs, 1, true, aStart, aEnd - aStart);
            const panel = new THREE.Mesh(geo, railGlassMat);
            panel.position.set(cx, yBase + (h - 0.08) / 2 + 0.04, cz);
            ch.add(panel);
            const pts = [];
            for (let i = 0; i <= segs; i++) {
                const a = aStart + (i / segs) * (aEnd - aStart);
                pts.push(new THREE.Vector3(cx + Math.sin(a) * radius, yBase + h, cz + Math.cos(a) * radius));
            }
            const rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs, 0.028, 6, false), steelMat);
            ch.add(rail);
            [0, 0.5, 1].forEach(t => {
                const a = aStart + t * (aEnd - aStart);
                addBox(ch, 0.042, h, 0.042, cx + Math.sin(a) * radius, yBase + h / 2, cz + Math.cos(a) * radius, steelMat, false);
            });
        };

        // ── 1. Base Plinth, Sun Deck & Front-Right Granite Entrance Steps ──
        addBox(ch, 12.6, 0.42, 8.6, 0.1, 0.21, -2.5, creamWallMat, false); // Building base slab
        addBox(ch, 10.6, 0.14, 3.2, -1.3, 0.07, 1.5, deckMat, false);       // Poolside sun deck behind pool
        // 3 flamed dark-granite entrance steps front-right
        [0, 1, 2].forEach(s => {
            addBox(ch, 2.05, 0.14, 0.44 + (2 - s) * 0.36, 4.35, 0.07 + s * 0.135, 1.38 - s * 0.20, graniteStepMat, false);
        });

        // ── 2. Building Structural Core (G+2: G 0.42..3.65, L1 3.65..6.85, L2 6.85..10.05) ──
        // Main center-right solid core
        addBox(ch, 8.2, 9.63, 6.8, 1.9, 5.235, -3.6, mochaMat, true);
        // Stepped left wing core (recessed slightly back for layered depth)
        addBox(ch, 3.6, 3.23, 6.2, -4.0, 2.035, -3.7, ledgestoneMat, true);   // G: Natural stacked ledgestone
        addBox(ch, 3.6, 3.20, 6.2, -4.0, 5.25, -3.7, taupeLightMat, true);    // L1: Taupe-beige stucco
        addBox(ch, 3.6, 3.20, 6.0, -4.0, 8.45, -3.8, mochaMat, true);         // L2: Back terrace wall

        // Front Left Wing Windows (G ledgestone + L1 stucco + L2 terrace sliding door)
        addFramedWindow(-4.0, 2.15, -0.58, 1.72, 1.52);
        addFramedWindow(-4.0, 5.30, -0.58, 1.72, 1.52);
        addFramedWindow(-3.8, 8.35, -0.78, 1.88, 2.55);

        // Ground-Right Entrance Bay: Polished Grey-Taupe Emperador Marble + White Grooved Strip + Grand Carved Double Teak Door
        addBox(ch, 3.30, 3.23, 0.22, 4.35, 2.035, -0.14, marbleMat, false);
        addBox(ch, 0.62, 3.23, 0.25, 2.95, 2.035, -0.13, grooveMat, false);
        addBox(ch, 1.86, 2.48, 0.14, 4.35, 1.66, -0.02, doorMat, false);
        addBox(ch, 2.02, 0.12, 0.20, 4.35, 2.92, 0.00, darkFrameMat, false);
        // Right elevation framed windows across G, L1, L2
        [-1.1, -2.5, -3.9].forEach(wz => addFramedWindow(6.02, 2.10, wz, 0.92, 1.52, Math.PI / 2));
        [-1.5, -3.4].forEach(wz => addFramedWindow(6.02, 5.30, wz, 1.05, 1.48, Math.PI / 2));
        [-1.5, -3.4].forEach(wz => addFramedWindow(6.02, 8.45, wz, 1.05, 1.48, Math.PI / 2));

        // Center Panoramic Mullioned Curtain Glass Bay across G, L1, L2
        [2.035, 5.25, 8.45].forEach((gy, fl) => {
            const gh = fl === 0 ? 3.12 : 2.98;
            addBox(ch, 2.95, gh, 0.12, -0.68, gy, -0.22, curtainGlassMat, false);
            // Slim metallic horizontal transom & vertical mullions
            addBox(ch, 3.00, 0.07, 0.16, -0.68, gy + 0.35, -0.18, steelMat, false);
            addBox(ch, 0.07, gh, 0.16, -0.68, gy, -0.18, steelMat, false);
            addBox(ch, 0.07, gh, 0.16, -2.12, gy, -0.18, steelMat, false);
            addBox(ch, 0.07, gh, 0.16, 0.78, gy, -0.18, steelMat, false);
            // Narrow vertical glass slot right of the teak louver column
            addBox(ch, 0.56, gh, 0.12, 2.38, gy, -0.22, curtainGlassMat, false);
        });

        // Continuous 3-Story Vertical Golden-Teak Wood Louver Column (9 deep 3D fins)
        for (let i = 0; i < 9; i++) {
            const fx = 0.88 + i * 0.155;
            addBox(ch, 0.075, 9.60, 0.24, fx, 5.22, -0.12, teakMat, true);
        }

        // L1 Right Mocha-Taupe Feature Wall: 6 Staggered Recessed Glowing Horizontal Light Slots
        [
            [3.55, 6.08, 0.72], [4.92, 6.26, 0.68],
            [3.92, 5.58, 0.90], [5.18, 5.14, 0.72],
            [3.58, 4.74, 0.78], [4.86, 4.46, 0.66]
        ].forEach(([sx, sy, sw]) => {
            addBox(ch, sw + 0.08, 0.17, 0.08, sx, sy, -0.18, whiteMat, false);
            addBox(ch, sw, 0.09, 0.09, sx, sy, -0.15, warmLedMat, false);
        });

        // L2 Right Mocha-Taupe Crown Wall: Prominent Official AVATAR 3 / ASPIREALTY Emblem
        new THREE.TextureLoader().load('assets/avatar3-schematic-logo.png', ltex => {
            ltex.anisotropy = Math.min(16, renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
            if (THREE.sRGBEncoding) ltex.encoding = THREE.sRGBEncoding;
            const logoMat = new THREE.MeshBasicMaterial({ map: ltex, transparent: true, alphaTest: 0.04, side: THREE.FrontSide, toneMapped: false, fog: false });
            const shMat = new THREE.MeshBasicMaterial({ map: ltex, color: 0x261a10, transparent: true, opacity: 0.26, alphaTest: 0.06, side: THREE.FrontSide, depthWrite: false, fog: false });
            const lw = 1.85, lh = 1.85, lx = 4.35, ly = 9.04;
            const sh = new THREE.Mesh(new THREE.PlaneGeometry(lw, lh), shMat);
            sh.position.set(lx + 0.03, ly - 0.03, -0.16);
            ch.add(sh);
            const lf = new THREE.Mesh(new THREE.PlaneGeometry(lw, lh), logoMat);
            lf.position.set(lx, ly, -0.12);
            lf.name = 'ClubhouseAvatar3Logo';
            ch.add(lf);
        });

        // ── 3. Four Signature Sweeping White Sculptural Ribbons + Teak Soffits + Warm Pot-Lights ──
        // (a) Top Crown Roof Hood sweeping across front & wrapping down right edge
        const rCrownOut = new THREE.SplineCurve([
            new THREE.Vector2(-2.95, 10.92), new THREE.Vector2(1.60, 10.95), new THREE.Vector2(6.15, 10.92),
            new THREE.Vector2(7.05, 10.35), new THREE.Vector2(7.25, 8.20), new THREE.Vector2(6.95, 5.45), new THREE.Vector2(6.48, 3.65)
        ]).getPoints(44).map(v => [v.x, v.y]);
        const rCrownIn = new THREE.SplineCurve([
            new THREE.Vector2(-2.95, 10.12), new THREE.Vector2(1.60, 10.14), new THREE.Vector2(5.90, 10.12),
            new THREE.Vector2(6.42, 9.65), new THREE.Vector2(6.62, 8.05), new THREE.Vector2(6.42, 5.45), new THREE.Vector2(6.12, 3.65)
        ]).getPoints(44).map(v => [v.x, v.y]);
        addExtrudedRibbon(rCrownOut, rCrownIn, 7.6, -2.55, whiteMat, 0.04);
        // Warm golden-teak soffit lining underside of top crown overhang
        addBox(ch, 9.15, 0.08, 1.35, 1.65, 10.08, 0.45, teakMat, false);

        // Flush 3D Extruded "Clubhouse" Navy-Blue Script Channel Letters on Top-Left Crown Fascia
        const signFaceMat = new THREE.MeshBasicMaterial({ map: tex.signTex, transparent: true, alphaTest: 0.2, side: THREE.FrontSide, toneMapped: false, fog: false });
        const signDepthMat = new THREE.MeshBasicMaterial({ map: tex.signTex, color: 0x07204d, transparent: true, alphaTest: 0.2, side: THREE.FrontSide, toneMapped: false, fog: false });
        [-0.04, -0.02, 0.0].forEach(dz => {
            const sl = new THREE.Mesh(new THREE.PlaneGeometry(3.25, 0.80), signDepthMat);
            sl.position.set(-0.98, 10.52, 1.30 + dz);
            ch.add(sl);
        });
        const signFront = new THREE.Mesh(new THREE.PlaneGeometry(3.25, 0.80), signFaceMat);
        signFront.position.set(-0.98, 10.52, 1.33);
        signFront.name = 'ClubhouseSignFront';
        ch.add(signFront);

        // (b) Top-Left Pergola Skylight Canopy -> S-curve down-right into L2 Front Balcony Fascia
        const rPergOut = new THREE.SplineCurve([
            new THREE.Vector2(-6.45, 8.65), new THREE.Vector2(-4.40, 8.72), new THREE.Vector2(-2.25, 8.65),
            new THREE.Vector2(-0.55, 7.82), new THREE.Vector2(1.25, 7.22), new THREE.Vector2(6.48, 7.20)
        ]).getPoints(44).map(v => [v.x, v.y]);
        const rPergIn = new THREE.SplineCurve([
            new THREE.Vector2(-6.45, 8.28), new THREE.Vector2(-4.40, 8.32), new THREE.Vector2(-2.25, 8.26),
            new THREE.Vector2(-0.68, 7.45), new THREE.Vector2(1.25, 6.84), new THREE.Vector2(6.48, 6.82)
        ]).getPoints(44).map(v => [v.x, v.y]);
        addExtrudedRibbon(rPergOut, rPergIn, 2.25, 0.15, whiteMat, 0.03);
        // Pergola skylight opening beams + glass on far left
        [-5.6, -4.8, -4.0, -3.2].forEach(rx => addBox(ch, 0.12, 0.10, 1.65, rx, 8.48, 0.15, whiteMat, false));
        addBox(ch, 3.1, 0.04, 1.65, -4.4, 8.54, 0.15, railGlassMat, false);
        // L2 Main Balcony Floor Slab & Teak Soffit
        addBox(ch, 7.6, 0.36, 1.95, 2.55, 7.00, 0.25, whiteMat, true);
        addBox(ch, 7.5, 0.06, 1.80, 2.55, 6.81, 0.25, teakMat, false);

        // (c) Bold Diagonal Ground-to-L1 Sweeping Ribbon + L1 Main Balcony Fascia
        const rDiagOut = new THREE.SplineCurve([
            new THREE.Vector2(-3.55, 0.42), new THREE.Vector2(-2.85, 2.85), new THREE.Vector2(-2.05, 5.25),
            new THREE.Vector2(-1.15, 6.95), new THREE.Vector2(0.85, 7.20)
        ]).getPoints(32).map(v => [v.x, v.y]);
        const rDiagIn = new THREE.SplineCurve([
            new THREE.Vector2(-3.08, 0.42), new THREE.Vector2(-2.40, 2.80), new THREE.Vector2(-1.60, 5.15),
            new THREE.Vector2(-0.78, 6.58), new THREE.Vector2(0.85, 6.82)
        ]).getPoints(32).map(v => [v.x, v.y]);
        addExtrudedRibbon(rDiagOut, rDiagIn, 1.45, 0.55, whiteMat, 0.03);

        // (d) Ground Arch Ribbon hugging panoramic glass bay -> L1 Front Balcony Fascia
        const rArchOut = new THREE.SplineCurve([
            new THREE.Vector2(-2.60, 0.42), new THREE.Vector2(-2.28, 2.45), new THREE.Vector2(-1.55, 3.75),
            new THREE.Vector2(-0.20, 3.98), new THREE.Vector2(6.48, 3.98)
        ]).getPoints(40).map(v => [v.x, v.y]);
        const rArchIn = new THREE.SplineCurve([
            new THREE.Vector2(-2.18, 0.42), new THREE.Vector2(-1.86, 2.40), new THREE.Vector2(-1.22, 3.36),
            new THREE.Vector2(-0.20, 3.60), new THREE.Vector2(6.48, 3.60)
        ]).getPoints(40).map(v => [v.x, v.y]);
        addExtrudedRibbon(rArchOut, rArchIn, 2.10, 0.25, whiteMat, 0.03);
        addBox(ch, 7.6, 0.36, 1.95, 2.55, 3.78, 0.28, whiteMat, true);
        addBox(ch, 7.5, 0.06, 1.80, 2.55, 3.59, 0.28, teakMat, false);

        // Rounded corner extensions wrapping L1 & L2 balcony edges cleanly onto the right elevation
        [3.78, 7.00].forEach(by => {
            const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 0.38, 18, 1, false, 0, Math.PI / 2), whiteMat);
            cap.position.set(5.32, by, 0.05);
            ch.add(cap);
            const sof = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, 0.06, 18, 1, false, 0, Math.PI / 2), teakMat);
            sof.position.set(5.32, by - 0.19, 0.05);
            ch.add(sof);
        });

        // Cantilevered Rounded D-Shaped Left L2 Balcony & Straight Left L1 Balcony
        addBox(ch, 3.85, 0.34, 1.65, -4.25, 6.84, 0.32, whiteMat, true);
        addBox(ch, 3.70, 0.06, 1.50, -4.25, 6.66, 0.32, teakMat, false);
        const l2Round = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.34, 16, 1, false, Math.PI, Math.PI), whiteMat);
        l2Round.position.set(-6.15, 6.84, 0.32);
        ch.add(l2Round);
        addBox(ch, 3.50, 0.32, 1.25, -4.05, 3.68, 0.15, whiteMat, true);

        // Recessed Warm LED Pot-Lights in balcony & crown soffits
        const potGeo = new THREE.CircleGeometry(0.11, 14);
        potGeo.rotateX(Math.PI / 2);
        [[10.02, [-1.5, 1.0, 3.5, 5.2], 0.48], [6.76, [0.5, 2.5, 4.5], 0.55], [3.54, [-0.5, 1.5, 3.5, 5.0], 0.58]].forEach(([py, xs, pz]) => {
            xs.forEach(px => {
                const pl = new THREE.Mesh(potGeo, warmLedMat);
                pl.position.set(px, py, pz);
                ch.add(pl);
            });
        });

        // Tempered Blue-Glass Balcony Railings on all 4 terrace/balcony runs
        addGlassRailing(-1.25, 1.15, 5.32, 1.15, 3.96);
        addCurvedGlassRailing(5.32, 0.05, 1.12, 3.96, 0, Math.PI / 2);
        addGlassRailing(-1.05, 1.15, 5.32, 1.15, 7.18);
        addCurvedGlassRailing(5.32, 0.05, 1.12, 7.18, 0, Math.PI / 2);
        addGlassRailing(-6.15, 1.12, -2.55, 1.12, 7.00);
        addCurvedGlassRailing(-6.15, 0.32, 0.82, 7.00, Math.PI, Math.PI * 2);
        addGlassRailing(-5.75, 0.72, -2.45, 0.72, 3.84);

        // ── 4. Foreground Raised Cream Swimming Pool (hollow 4-wall basin so azure mosaic water shows clearly!) ──
        const pCx = -2.85, pCz = 5.95, pW = 7.20, pD = 6.20, pH = 0.62, wallT = 0.34;
        // 4 outer cream basin walls + 4 hollow beige coping ledge strips (open cavity inside!)
        addBox(ch, pW + wallT * 2, pH, wallT, pCx, pH / 2, pCz - pD / 2 - wallT / 2, creamWallMat, true);
        addBox(ch, pW + wallT * 2, pH, wallT, pCx, pH / 2, pCz + pD / 2 + wallT / 2, creamWallMat, true);
        addBox(ch, wallT, pH, pD, pCx - pW / 2 - wallT / 2, pH / 2, pCz, creamWallMat, true);
        addBox(ch, wallT, pH, pD, pCx + pW / 2 + wallT / 2, pH / 2, pCz, creamWallMat, true);
        const copT = wallT + 0.08, copH = 0.09, copY = pH + 0.03;
        addBox(ch, pW + copT * 2, copH, copT, pCx, copY, pCz - pD / 2 - wallT / 2, deckMat, false);
        addBox(ch, pW + copT * 2, copH, copT, pCx, copY, pCz + pD / 2 + wallT / 2, deckMat, false);
        addBox(ch, copT, copH, pD, pCx - pW / 2 - wallT / 2, copY, pCz, deckMat, false);
        addBox(ch, copT, copH, pD, pCx + pW / 2 + wallT / 2, copY, pCz, deckMat, false);
        // Cobalt mosaic tile inner waterline rim + basin floor
        addBox(ch, pW, 0.24, pD, pCx, 0.14, pCz, poolTileMat, false);
        const rimMat = new THREE.MeshStandardMaterial({ color: toLin(0x1b6ea8), roughness: 0.25, metalness: 0.10, fog: false });
        addBox(ch, pW, 0.20, 0.06, pCx, pH - 0.11, pCz - pD / 2 + 0.03, rimMat, false);
        addBox(ch, pW, 0.20, 0.06, pCx, pH - 0.11, pCz + pD / 2 - 0.03, rimMat, false);
        addBox(ch, 0.06, 0.20, pD, pCx - pW / 2 + 0.03, pH - 0.11, pCz, rimMat, false);
        addBox(ch, 0.06, 0.20, pD, pCx + pW / 2 - 0.03, pH - 0.11, pCz, rimMat, false);
        // Rippled azure PBR water surface filling the open cavity
        const pWater = new THREE.Mesh(new THREE.PlaneGeometry(pW - 0.02, pD - 0.02), poolWaterMat);
        pWater.rotation.x = -Math.PI / 2;
        pWater.position.set(pCx, pH - 0.03, pCz);
        pWater.name = 'ClubhousePoolWater';
        ch.add(pWater);
        // Brushed stainless-steel curved pool ladder
        [-0.22, 0.22].forEach(lx => {
            const railCurve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(-4.1 + lx, 0.30, 3.05),
                new THREE.Vector3(-4.1 + lx, 1.10, 3.02),
                new THREE.Vector3(-4.1 + lx, 1.16, 2.75),
                new THREE.Vector3(-4.1 + lx, 0.66, 2.60)
            ]);
            ch.add(new THREE.Mesh(new THREE.TubeGeometry(railCurve, 12, 0.028, 6, false), steelMat));
        });
        // Tasteful stylized seated poolside sunbather perched on the west coping rim facing into the water
        const skinMat = new THREE.MeshStandardMaterial({ color: toLin(0xd29c76), roughness: 0.72, fog: false });
        const swimMat = new THREE.MeshStandardMaterial({ color: toLin(0x1f2937), roughness: 0.78, fog: false });
        const bX = pCx - pW / 2 - 0.12, bZ = pCz + 0.45;
        addBox(ch, 0.24, 0.44, 0.28, bX, copY + 0.28, bZ, skinMat, false);
        const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), skinMat);
        pHead.position.set(bX + 0.02, copY + 0.62, bZ);
        ch.add(pHead);
        addBox(ch, 0.30, 0.16, 0.32, bX + 0.10, copY + 0.10, bZ, swimMat, false);

        // ── 5. Sun Deck Lounge Furniture & 2 Purple-and-White Striped Octagonal Umbrellas ──
        const addLounger = (lx, lz, yawDeg = 0) => {
            const lg = new THREE.Group();
            lg.position.set(lx, 0.14, lz);
            lg.rotation.y = yawDeg * Math.PI / 180;
            addBox(lg, 0.78, 0.12, 1.88, 0, 0.26, 0, whiteMat, true);
            addBox(lg, 0.72, 0.09, 1.24, 0, 0.36, 0.28, navyMat, false);
            addBox(lg, 0.72, 0.09, 0.72, 0, 0.56, -0.56, navyMat, false, 0.58);
            addBox(lg, 0.52, 0.07, 0.20, 0, 0.74, -0.74, whiteMat, false, 0.58);
            [[-0.34, -0.76], [0.34, -0.76], [-0.34, 0.76], [0.34, 0.76]].forEach(([px, pz]) => {
                addBox(lg, 0.06, 0.24, 0.06, px, 0.12, pz, whiteMat, false);
            });
            ch.add(lg);
        };
        addLounger(-2.35, 1.75, 10);
        addLounger(0.35, 1.75, -14);
        // White square side table between loungers
        addBox(ch, 0.54, 0.06, 0.54, -1.00, 0.54, 1.80, whiteMat, false);
        [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]].forEach(([tx, tz]) => {
            addBox(ch, 0.05, 0.40, 0.05, -1.00 + tx, 0.34, 1.80 + tz, whiteMat, false);
        });

        // Two Signature Purple-and-White Striped Octagonal Patio Umbrellas
        const addUmbrella = (ux, uz) => {
            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 2.55, 8), steelMat);
            pole.position.set(ux, 1.42, uz);
            ch.add(pole);
            const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.52, 0.46, 16), umbMat);
            canopy.position.set(ux, 2.66, uz);
            canopy.castShadow = true;
            ch.add(canopy);
        };
        addUmbrella(-3.55, 2.38);
        addUmbrella(1.38, 2.38);

        // ── 6. Charcoal Paver Entrance Walkway & Layered Tropical Planting ──
        addBox(ch, 2.35, 0.08, 12.2, 4.15, 0.04, 7.5, charcoalPaverMat, false);
        // Foreground burgundy/crimson & purple foliage cluster with white blossoms at front-left pool corner
        const addShrub = (sx, sz, r, mat, flowers = false, fMat = flowerWhiteMat) => {
            const b = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), mat);
            b.scale.set(1.22, 0.80, 1.12);
            b.position.set(sx, r * 0.56, sz);
            ch.add(b);
            if (flowers) {
                for (let k = 0; k < 3; k++) {
                    const fl = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.24, 0), fMat);
                    fl.position.set(sx + (k - 1) * r * 0.52, r * 0.92, sz + ((k % 2) * 0.14 - 0.07));
                    ch.add(fl);
                }
            }
        };
        [[-6.3, 9.6, 0.68], [-5.2, 9.9, 0.72], [-4.0, 9.8, 0.64]].forEach(([sx, sz, r], i) => {
            addShrub(sx, sz, r, i % 2 === 0 ? leafBurgundyMat : leafPurpleMat, true, flowerWhiteMat);
        });
        [[-2.8, 9.8, 0.42], [-1.8, 9.8, 0.40], [-0.8, 9.8, 0.42], [0.2, 9.8, 0.40], [1.2, 9.7, 0.42]].forEach(([sx, sz, r]) => {
            addShrub(sx, sz, r, leafGreenMat, true, flowerYellowMat);
        });
        // Trimmed green hedge border along right side of entrance walkway
        [2.2, 3.3, 4.4, 5.5, 6.6, 7.7].forEach(hz => {
            addShrub(5.55, hz, 0.44, leafGreenMat, hz > 4.0, flowerWhiteMat);
        });

        // 6 Realistic Curved Tropical Coconut/Areca Palms (ringed PBR trunks + 14-frond feathery alpha crowns!)
        const trunkMat = new THREE.MeshStandardMaterial({
            map: tex.palmTrunkTex, normalMap: tex.palmTrunkNormal, normalScale: new THREE.Vector2(1.0, 1.0),
            roughnessMap: tex.palmTrunkRough, roughness: tex.palmTrunkRough ? 1.0 : 0.90,
            color: 0xffffff, envMapIntensity: 0.22, fog: false
        });
        const frondMat = new THREE.MeshStandardMaterial({
            map: tex.palmFrondTex, alphaTest: 0.35, transparent: false,
            roughness: 0.68, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 0.30, fog: false
        });
        const addPalm = (px, pz, h, leanX, leanZ) => {
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(px, 0, pz),
                new THREE.Vector3(px + leanX * 0.35, h * 0.42, pz + leanZ * 0.35),
                new THREE.Vector3(px + leanX, h, pz + leanZ)
            ]);
            const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.135, 8, false), trunkMat);
            trunk.castShadow = true;
            ch.add(trunk);
            const crown = new THREE.Vector3(px + leanX, h, pz + leanZ);
            // Two lush tiers of arching feathery fronds (upper 6 rising + lower 8 drooping gracefully)
            [
                { count: 6, len: 2.35, width: 1.08, pitch: 0.68, droop: 1.10, twist: 0.25 },
                { count: 8, len: 2.95, width: 1.25, pitch: 1.28, droop: 1.55, twist: 0.0 }
            ].forEach(tier => {
                for (let i = 0; i < tier.count; i++) {
                    const a = (i / tier.count) * Math.PI * 2 + tier.twist + (px * 0.27);
                    const fLen = tier.len * (0.90 + ((i * 3) % 3) * 0.08);
                    const geo = new THREE.PlaneGeometry(tier.width, fLen, 1, 6);
                    geo.translate(0, fLen / 2, 0); // pivot cleanly at stem base!
                    const pos = geo.attributes.position;
                    for (let k = 0; k < pos.count; k++) {
                        const t = pos.getY(k) / fLen;
                        // +Z rotates to -Y (graceful downward droop) under positive rotation.x!
                        pos.setZ(k, t * t * tier.droop);
                    }
                    geo.computeVertexNormals();
                    const frond = new THREE.Mesh(geo, frondMat);
                    frond.position.copy(crown);
                    frond.rotation.order = 'YXZ';
                    frond.rotation.y = a;
                    frond.rotation.x = tier.pitch;
                    ch.add(frond);
                }
            });
        };
        addPalm(-7.0, 2.2, 6.8, -0.55, 0.45);
        addPalm(-6.6, -2.5, 8.2, -0.70, -0.25);
        addPalm(7.2, 1.4, 7.6, 0.55, 0.30);
        addPalm(7.5, -3.2, 8.8, 0.65, -0.35);
        addPalm(2.8, 9.6, 5.2, 0.25, 0.30);
        addPalm(-7.2, 7.0, 5.8, -0.45, 0.35);

        layoutWorldGroup.add(ch);
        if (renderer) renderer.shadowMap.needsUpdate = true;
    }

    function setupDownloadedLandscaping() {
        if (!THREE.GLTFLoader || !window.AVATAR3_TREES_B64 || !window.AVATAR3_BENCH_B64) return;
        const parse = data => new Promise((resolve, reject) => {
            const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
            new THREE.GLTFLoader().parse(bytes.buffer, '', gltf => resolve(gltf.scene), reject);
        });
        Promise.all([parse(window.AVATAR3_TREES_B64), parse(window.AVATAR3_BENCH_B64)]).then(([trees, bench]) => {
            const landscaping = new THREE.Group();
            landscaping.name = 'DownloadedParkLandscaping';
            layoutWorldGroup.add(landscaping);
            const placements = [];

            // Perimeter border trees removed to showcase the high-end masonry compound wall cleanly.
            // Keep lush 3D trees & alcove benches strictly inside all 4 parks!
            const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;
            const parks = [
                {
                    name: 'Park-1',
                    trees: [[79.4, 11.2], [88.6, 7.6], [88.2, 1.4], [80.6, 1.8], [86.0, 9.8]],
                    benches: [[80.8, 6.4, -0.45], [87.0, 3.8, -0.45], [84.2, 8.9, 2.69]]
                },
                {
                    name: 'Park-2',
                    trees: [[-57.6, 25.0], [-47.2, 24.4], [-55.4, 33.4], [-47.0, 43.2], [-49.6, 42.6], [-54.4, 24.4], [-52.6, 42.2]],
                    benches: [[-55.4, 30.8, 0.70], [-49.4, 32.8, -2.35], [-47.8, 40.2, -2.35]]
                },
                {
                    name: 'Park-3',
                    trees: [[-72.8, -31.4], [-63.4, -31.8], [-71.0, -21.8], [-69.0, -13.8], [-66.8, 0.5], [-62.2, 9.8], [-68.6, -5.8], [-66.8, -21.0]],
                    benches: [[-62.6, -21.2, Math.PI / 2], [-62.6, -13.2, Math.PI / 2], [-62.6, -6.5, Math.PI / 2], [-62.6, 0.5, Math.PI / 2]]
                },
                {
                    name: 'Park-4',
                    trees: [[-88.8, -55.8], [-85.2, -56.2], [-80.5, -56.2], [-83.8, -45.8], [-86.6, -50.6]],
                    benches: [[-77.8, -51.6, -Math.PI / 2], [-77.8, -46.8, -Math.PI / 2]]
                }
            ];
            parks.forEach(park => park.trees.forEach(([x, z], index) => placements.push({
                position: new THREE.Vector3(x, 0.04, z),
                height: 3.2 + ((index * 37) % 10) * 0.155,
                yaw: index * 1.9
            })));

            trees.traverse(obj => {
                if (!obj.isMesh || !obj.material) return;
                obj.material.fog = false;
                obj.material.envMapIntensity = 0.26;
                if (obj.material.map) {
                    obj.material.map.anisotropy = Math.min(16, maxAniso);
                    obj.material.map.needsUpdate = true;
                    if (obj.material.map.image) {
                        const isLeaf = String(obj.material.name || '').toLowerCase().includes('leav');
                        const pbr = derivePBRMaps(obj.material.map.image, {
                            maxSize: 512,
                            normalStrength: isLeaf ? 2.4 : 3.2,
                            minRough: isLeaf ? 0.68 : 0.80,
                            maxRough: 0.96
                        });
                        if (pbr.normalMap) { obj.material.normalMap = pbr.normalMap; obj.material.normalScale = new THREE.Vector2(isLeaf ? 0.65 : 1.05, isLeaf ? 0.65 : 1.05); }
                        if (pbr.roughnessMap) { obj.material.roughnessMap = pbr.roughnessMap; obj.material.roughness = 1.0; }
                        else { obj.material.roughness = 0.88; }
                    }
                } else {
                    obj.material.roughness = 0.88;
                }
                if (String(obj.material.name || '').toLowerCase().includes('leav')) {
                    obj.material.alphaTest = 0.30;
                    obj.material.side = THREE.DoubleSide;
                }
            });
            instanceLandscapeModel(trees, placements, landscaping, 'BorderAndParkTrees');

            const benchPlacements = parks.flatMap(park => park.benches.map(([x, z, yaw]) => ({
                position: new THREE.Vector3(x, 0.04, z), yaw, width: 0.94, park: park.name
            })));
            bench.traverse(obj => {
                if (!obj.isMesh || !obj.material) return;
                obj.material.fog = false;
                const mn = String(obj.material.name || '').toLowerCase();
                if (obj.material.map && obj.material.map.image) {
                    obj.material.map.anisotropy = Math.min(16, maxAniso);
                    const pbr = derivePBRMaps(obj.material.map.image, { maxSize: 512, normalStrength: 2.8, minRough: 0.44, maxRough: 0.88 });
                    if (pbr.normalMap) { obj.material.normalMap = pbr.normalMap; obj.material.normalScale = new THREE.Vector2(0.95, 0.95); }
                    if (pbr.roughnessMap) { obj.material.roughnessMap = pbr.roughnessMap; obj.material.roughness = 1.0; }
                } else if (/metal|iron|steel/.test(mn)) {
                    obj.material.roughness = 0.32; obj.material.metalness = 0.78; obj.material.envMapIntensity = 0.95;
                }
            });
            instanceLandscapeModel(bench, benchPlacements, landscaping, 'ParkBenches');

            addParkPlayEquipment(landscaping);
            addParkPolishingProps(landscaping);
            updateStreetLightGlow();

            landscaping.userData = {
                treeCount: placements.length,
                benchCount: benchPlacements.length,
                parkBenches: parks.map(park => ({ park: park.name, count: park.benches.length }))
            };
            if (renderer) renderer.shadowMap.needsUpdate = true;
        }).catch(error => console.error('Downloaded landscaping could not load:', error));
    }

    // Preserve physical prop proportions under the calibrated layout's unequal X/Z scale.
    function metricPropMatrix(position, yaw, scale = 1) {
        const heightScale = calibration.scale;
        return new THREE.Matrix4().makeTranslation(position.x, position.y, position.z)
            .multiply(new THREE.Matrix4().makeScale(1 / (heightScale * calibration.width),
                1 / heightScale, 1 / (heightScale * calibration.depth)))
            .multiply(new THREE.Matrix4().makeRotationY(yaw))
            .multiply(new THREE.Matrix4().makeScale(scale * heightScale, scale * heightScale, scale * heightScale));
    }

    function instanceLandscapeModel(model, placements, parent, name) {
        if (!placements.length) return;
        model.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(model);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        model.traverse(object => {
            if (!object.isMesh) return;
            const mesh = new THREE.InstancedMesh(object.geometry,object.material,placements.length);
            mesh.name = name;
            mesh.castShadow = false;
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
            placements.forEach((item,index) => {
                const scale = item.width ? item.width/Math.max(size.x,size.z) : item.height/size.y;
                const matrix = metricPropMatrix(item.position, item.yaw, scale);
                matrix.multiply(new THREE.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z));
                matrix.multiply(object.matrixWorld);
                mesh.setMatrixAt(index,matrix);
            });
            mesh.instanceMatrix.needsUpdate = true;
            parent.add(mesh);
        });
    }

    function setup3DLandscaping() {
        const treesGroup = new THREE.Group();
        treesGroup.name = "Landscaping3D";

        const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a2e18, roughness: 0.9 });
        const foliageMat1 = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.65 });
        const foliageMat2 = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.6 });
        const foliageMat3 = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.55 });
        const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.5, side: THREE.DoubleSide });

        function addTree(x, z, s, isPalm) {
            const tree = new THREE.Group();
            tree.position.set(x, 0, z);

            if (isPalm) {
                // Curved trunk
                const trunkGeo = new THREE.CylinderGeometry(0.18 * s, 0.28 * s, 3.8 * s, 7);
                const trunk = new THREE.Mesh(trunkGeo, trunkMat);
                trunk.position.set(0, 1.9 * s, 0);
                trunk.rotation.z = (Math.random() - 0.5) * 0.15;
                trunk.castShadow = true;
                tree.add(trunk);

                // Palm Fronds
                for (let i = 0; i < 7; i++) {
                    const leafGeo = new THREE.ConeGeometry(0.8 * s, 2.6 * s, 4);
                    const leaf = new THREE.Mesh(leafGeo, palmLeafMat);
                    leaf.rotation.x = Math.PI / 2.3;
                    leaf.rotation.y = (i / 7) * Math.PI * 2;
                    leaf.position.set(0, 3.7 * s, 0);
                    leaf.castShadow = true;
                    tree.add(leaf);
                }
            } else {
                // Deciduous / Boulevard Shade Tree
                const trunkGeo = new THREE.CylinderGeometry(0.22 * s, 0.35 * s, 2.4 * s, 7);
                const trunk = new THREE.Mesh(trunkGeo, trunkMat);
                trunk.position.set(0, 1.2 * s, 0);
                trunk.castShadow = true;
                tree.add(trunk);

                // Multi-tiered leafy canopy
                const tier1Geo = new THREE.DodecahedronGeometry(1.6 * s, 1);
                const tier1 = new THREE.Mesh(tier1Geo, foliageMat1);
                tier1.position.set(0, 2.7 * s, 0);
                tier1.castShadow = true;
                tree.add(tier1);

                const tier2Geo = new THREE.DodecahedronGeometry(1.2 * s, 1);
                const tier2 = new THREE.Mesh(tier2Geo, foliageMat2);
                tier2.position.set(0, 3.8 * s, 0);
                tier2.castShadow = true;
                tree.add(tier2);

                const tier3Geo = new THREE.DodecahedronGeometry(0.8 * s, 1);
                const tier3 = new THREE.Mesh(tier3Geo, foliageMat3);
                tier3.position.set(0, 4.7 * s, 0);
                tier3.castShadow = true;
                tree.add(tier3);
            }
            treesGroup.add(tree);
        }

        // Park-1 (East Entrance Boulevard & Garden)
        const park1Trees = [
            { x: 80, z: 9, s: 1.0 }, { x: 86, z: 12, s: 1.15 }, { x: 92, z: 14, s: 1.05 }
        ];
        park1Trees.forEach(t => addTree(t.x, t.z, t.s, false));

        // Park-2 (Southwest Palms & Playground)
        const park2Trees = [
            { x: -55, z: 38, s: 1.15, palm: true }, { x: -48, z: 42, s: 1.25, palm: true },
            { x: -52, z: 46, s: 1.1, palm: true }
        ];
        park2Trees.forEach(t => addTree(t.x, t.z, t.s, t.palm));

        // Park-3 (West Central Garden)
        const park3Trees = [
            { x: -64, z: 7, s: 1.1 }, { x: -60, z: 11, s: 1.15 }, { x: -65, z: 14, s: 1.0 }
        ];
        park3Trees.forEach(t => addTree(t.x, t.z, t.s, false));

        // Park-4 (Northwest Lawn)
        const park4Trees = [
            { x: -78, z: -55, s: 1.1 }, { x: -74, z: -50, s: 1.15 }, { x: -76, z: -45, s: 1.0 }
        ];
        park4Trees.forEach(t => addTree(t.x, t.z, t.s, false));


        // Small ornamental trees in park gaps; keep the car's road corridors clear.
        for (const [x, z] of [[78,14],[82,18],[87,20],[-56,43],[-51,48],[-47,46],[-66,8],[-69,13],[-80,-52],[-83,-48]]) {
            addTree(x, z, .65, false);
        }
        layoutWorldGroup.add(treesGroup);
    }

    /**
     * Build 3D Plots and Floating Circular Plot Buttons
     */
    function build3DPlotsAndButtons() {
        const coordsSource = (typeof plotCoordinatesAvatar3 !== 'undefined') ? plotCoordinatesAvatar3 : {};
        const plotNumbers = Object.keys(coordsSource);

        if (plotNumbers.length === 0) {
            console.warn('3D Layout: No plotCoordinates found.');
            return;
        }

        const allPlotPoints = {};
        plotNumbers.forEach(pNo => {
            const c = coordsSource[pNo];
            if (c && typeof c.left === 'number' && typeof c.top === 'number') {
                allPlotPoints[pNo] = {
                    x: (c.left / 2500 - 0.5) * LAYOUT_WIDTH,
                    z: (c.top / 1579 - 0.5) * LAYOUT_HEIGHT
                };
            }
        });

        plotNumbers.forEach(plotNo => {
            const pt = allPlotPoints[plotNo];
            if (!pt) return;
            const posX = pt.x;
            const posZ = pt.z;

            const detail = getPlotDetails(plotNo);
            const status = getPlotStatus(detail, plotNo);
            const colorHex = getStatusColorHex(status);
            const colorThree = new THREE.Color(colorHex);

            const nPlot = Number(plotNo);
            let pWidth, pDepth;
            if (nPlot >= 1 && nPlot <= 6) {
                pWidth = nPlot === 1 ? 5.2 : 3.9;
                pDepth = 6.2;
            } else {
                let minEW = 5.2, minNS = 4.6;
                plotNumbers.forEach(otherNo => {
                    const nOther = Number(otherNo);
                    if (otherNo === plotNo || (nOther >= 1 && nOther <= 6) || !allPlotPoints[otherNo]) return;
                    const dx = Math.abs(allPlotPoints[otherNo].x - posX);
                    const dz = Math.abs(allPlotPoints[otherNo].z - posZ);
                    if (dz < 2.2 && dx > 3.0 && dx < 9.0 && dx < minEW) minEW = dx;
                    if (dx < 2.2 && dz > 2.8 && dz < 9.0 && dz < minNS) minNS = dz;
                });
                pWidth = Math.min(minEW * 0.90, 5.9);
                pDepth = Math.min(minNS * 0.88, 5.5);
            }

            // 3D House Dimensions
            const houseW = pWidth * 0.72;
            const houseD = pDepth * 0.68;
            const houseH = 1.35;
            const plinthH = 0.06;
            const roofH = 1.05;

            const plotGroup = new THREE.Group();
            plotGroup.position.set(posX, 0, posZ);

            // 1. Invisible plot footprint pad (keeps full plot click/hover area without visual boundary slabs or pillars)
            const plinthGeo = new THREE.BoxGeometry(pWidth * 0.96, 0.14, pDepth * 0.96);
            const plinthMat = new THREE.MeshBasicMaterial({ visible: false });
            const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
            plinthMesh.position.y = 0.08;
            plotGroup.add(plinthMesh);

            // 2. Main 3D Architecture Model (Customizable: Villa, Duplex, Bungalow, Open Plot)
            const style = customPlotStyles[plotNo] || globalDefaultStyle || 'villa';
            plotGroup.name = isClubhousePlot(plotNo) ? 'Clubhouse-6' : ('Villa-' + plotNo);

            if (!isClubhousePlot(plotNo)) {
                const houseMesh = createPlotArchitectureMesh(plotNo, detail, status, colorHex, pWidth, pDepth, style, plotGroup);
                houseMesh.name = 'House-' + plotNo;
                plotGroup.add(houseMesh);
                plotMeshes[plotNo] = houseMesh;

                // Plot Number Sprite Floating Above Roof Peak
                const labelSprite = createPlotNumberSprite(plotNo, colorHex);
                labelSprite.position.set(0, houseMesh.userData.pHeight + 0.8, 0);
                labelSprite.name = 'PlotNumber-' + plotNo;
                labelSprite.userData = { plotNo, detail, status, statusHex: colorHex };
                plotGroup.traverse(object => {
                    if (object.isMesh) Object.assign(object.userData, { plotNo, detail, status, statusHex: colorHex });
                });
                labelSprite.renderOrder = 999;
                plotGroup.add(labelSprite);
                plotButtons[plotNo] = labelSprite;
            }

            layoutWorldGroup.add(plotGroup);
            plotGroups[plotNo] = plotGroup;
        });

        // Build the 1:1 3D Clubhouse & Pool Resort Compound on Plot No. 6 after plotGroups['1'] & ['6'] exist
        setupPlot6Clubhouse();
    }



    function roadFacingYaw(plotGroup, detail) {
        const plotNo = Number(detail?.plot_no ?? plotGroup?.name?.replace('Villa-', ''));
        if (plotNo >= 1 && plotNo <= 6) {
            const p1 = plotGroups['1']?.position;
            const p6 = plotGroups['6']?.position;
            const dx = (p1 && p6) ? (p1.x - p6.x) : 22.70;
            const dz = (p1 && p6) ? (p1.z - p6.z) : -12.20;
            const w = (typeof calibration !== 'undefined' && calibration?.width) || 1.27;
            const d = (typeof calibration !== 'undefined' && calibration?.depth) || 1.13;
            return Math.atan2((dz * d) / w, (-dx * w) / d);
        }
        const facing = String(detail?.facing || '').toLowerCase();
        if (facing.includes('east')) return Math.PI / 2;
        if (facing.includes('west')) return -Math.PI / 2;
        if (facing.includes('north')) return Math.PI;
        if (facing.includes('south')) return 0;
        if (plotGroup && plotGroup.position) {
            const roadsX = [-73.60, -57.65, -41.95, -25.95, -10.00, 5.90, 23.10, 41.10];
            let bestDx = Infinity;
            roadsX.forEach(rx => {
                const dx = rx - plotGroup.position.x;
                if (Math.abs(dx) < Math.abs(bestDx)) bestDx = dx;
            });
            return bestDx >= 0 ? Math.PI / 2 : -Math.PI / 2;
        }
        return 0;
    }

    function polishHouseTemplate(template, isFar = false, applyVertexOffsets = false) {
        if (!template) return;
        const farVillaPalette = {
            '03_-_Default': 0x8f5b30,
            '04_-_Default': 0x764320,
            '21_-_Default': 0x764320,
            '02_-_Default': 0x999083,
            '05_-_Default': 0x8a8175,
            '12_-_Car_Paint': 0xb39a7a,
            '24_-_Default': 0x908474,
            '16_-_Matte_Plastic': 0x736b61,
            '15_-_Glossy_Plastic': 0x7a746c,
            '18_-_Rubber': 0x62666c,
            '22_-_Default': 0x6d6154,
            '01_-_Default': 0x4a4f56,
            '13_-_Brushed_Metal_2': 0x2e343d,
            'Wall_Paint': 0x2e343d,
            '14_-_Polished_Aluminum': 0x2b3038,
            'Metal': 0x454b54,
            '17_-_Old_Copper_1': 0x4d4c4e,
            'Ceramic': 0x7d6e5f,
            'Solid_Glass': 0x283e54,
            '19_-_Glass_Thin_wall': 0x283e54,
            '11_-_Default': 0x3f752e
        };
        const metalMatSet = new Set(['13_-_Brushed_Metal_2', '14_-_Polished_Aluminum', 'Metal', '20_-_Polished_Aluminum']);
        const woodMatSet = new Set(['03_-_Default', '04_-_Default', '21_-_Default']);
        const stoneMatSet = new Set(['02_-_Default', '05_-_Default', '24_-_Default', 'Ceramic']);
        const maxAniso = Math.min(16, renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
        template.traverse(object => {
            if (!object.isMesh) return;
            const mat = object.material;
            if (!mat) return;
            const matName = String(mat.name || '');
            const isWater = matName.includes('06_-_Default');
            const isPoolLiner = matName.includes('Solid_Glass');
            const isLawnPatch = matName.includes('11_-_Default');
            const isGlass = /glass/i.test(matName) && !isPoolLiner;

            if (applyVertexOffsets && (isWater || isPoolLiner || isLawnPatch)) {
                const dy = isWater ? 0.11 : 0.025;
                object.position.y += dy;
            }

            mat.fog = false;
            // Smooth shading on ALL LODs prevents grazing-angle flat facets from flashing white when zoomed out.
            mat.flatShading = false;
            if (!isFar && mat.map) {
                mat.map.anisotropy = maxAniso;
                mat.map.needsUpdate = true;
            }
            if (isWater) {
                const { pondNormal } = getParkTextures();
                mat.color.setHex(0x109cc4);
                if (THREE.sRGBEncoding && mat.color.convertSRGBToLinear) mat.color.convertSRGBToLinear();
                if (pondNormal) { mat.normalMap = pondNormal; mat.normalScale = new THREE.Vector2(0.45, 0.45); }
                mat.roughness = 0.04;
                mat.metalness = 0.18;
                mat.envMapIntensity = 1.50;
                mat.transparent = true;
                mat.opacity = 0.94;
                mat.depthWrite = true;
                mat.side = THREE.DoubleSide;
                mat.polygonOffset = true;
                mat.polygonOffsetFactor = -2;
                mat.polygonOffsetUnits = -4;
            } else if (isPoolLiner || isLawnPatch) {
                if (isFar && farVillaPalette[matName]) {
                    mat.color.setHex(farVillaPalette[matName]);
                    if (THREE.sRGBEncoding && mat.color.convertSRGBToLinear) mat.color.convertSRGBToLinear();
                }
                mat.roughness = 0.94;
                mat.metalness = 0.0;
                mat.envMapIntensity = isFar ? 0.12 : 0.22;
                mat.side = isPoolLiner ? THREE.DoubleSide : THREE.FrontSide;
                mat.polygonOffset = true;
                mat.polygonOffsetFactor = -1;
                mat.polygonOffsetUnits = -2;
            } else if (isGlass) {
                mat.color.setHex(isFar && farVillaPalette[matName] ? farVillaPalette[matName] : 0x22364a);
                if (THREE.sRGBEncoding && mat.color.convertSRGBToLinear) mat.color.convertSRGBToLinear();
                mat.roughness = isFar ? 0.90 : 0.05;
                mat.metalness = isFar ? 0.0 : 0.80;
                mat.envMapIntensity = isFar ? 0.12 : 1.55;
                mat.side = THREE.DoubleSide;
            } else if (isFar) {
                if (farVillaPalette[matName]) {
                    mat.color.setHex(farVillaPalette[matName]);
                    if (THREE.sRGBEncoding && mat.color.convertSRGBToLinear) mat.color.convertSRGBToLinear();
                }
                mat.roughness = 0.94;
                mat.metalness = 0.0;
                mat.envMapIntensity = 0.12;
                mat.side = THREE.FrontSide;
            } else {
                if (metalMatSet.has(matName)) {
                    mat.roughness = 0.24;
                    mat.metalness = 0.84;
                    mat.envMapIntensity = 1.20;
                } else {
                    const isWood = woodMatSet.has(matName);
                    const isStone = stoneMatSet.has(matName);
                    if (mat.map && mat.map.image) {
                        const pbr = derivePBRMaps(mat.map.image, {
                            maxSize: 512,
                            normalStrength: isWood ? 3.0 : (isStone ? 2.9 : 2.8),
                            minRough: isWood ? 0.42 : (isStone ? 0.52 : 0.56),
                            maxRough: isWood ? 0.86 : 0.92
                        });
                        if (pbr.normalMap) { mat.normalMap = pbr.normalMap; mat.normalScale = new THREE.Vector2(0.95, 0.95); }
                        if (pbr.roughnessMap) { mat.roughnessMap = pbr.roughnessMap; mat.roughness = 1.0; }
                        else { mat.roughness = 0.82; }
                    } else {
                        mat.roughness = 0.82;
                    }
                    mat.metalness = 0.0;
                    mat.envMapIntensity = isWood ? 0.50 : (isStone ? 0.46 : 0.42);
                }
                mat.side = THREE.FrontSide;
            }
            mat.needsUpdate = true;
        });
    }

    function createPlotArchitectureMesh(plotNo, detail, status, colorHex, pWidth, pDepth, styleKey, plotGroup) {
        const style = styleKey || customPlotStyles[plotNo] || globalDefaultStyle || 'villa';
        if (style === 'downloaded' && downloadedHouseTemplate) {
            const wrapper = new THREE.Group();
            const yaw = roadFacingYaw(plotGroup, detail);
            const boxW = pWidth * 0.95;
            const boxD = pDepth * 0.95;
            const orthoX = Math.abs(Math.cos(yaw)) > 0.5;
            const nPlotNo = Number(plotNo);
            // Plots 1-6 are oriented to the diagonal avenue: fit width along road (pWidth) and depth into lot (pDepth)
            const fitX = (nPlotNo >= 1 && nPlotNo <= 6) ? boxW : (orthoX ? boxW : boxD);
            const fitZ = (nPlotNo >= 1 && nPlotNo <= 6) ? boxD : (orthoX ? boxD : boxW);
            const sx = fitX / downloadedHouseSize.x;
            const sz = fitZ / downloadedHouseSize.z;
            const minScale = Math.min(sx, sz);
            const scaleX = Math.min(sx, minScale * 1.32);
            const scaleZ = Math.min(sz, minScale * 1.32);
            // True 2-story luxury villa height (~6.5-7.2m world meters, matching 1.75m eye & 1.78m Fortuner!)
            const houseScaleY = Math.min((scaleX + scaleZ) * 0.96, 0.46);
            const baseY = 0.06;

            // Register transform for GPU InstancedMesh batches (~48 draw calls for all 206 houses).
            _tmpPos.set(plotGroup.position.x, plotGroup.position.y + baseY, plotGroup.position.z);
            _tmpQuat.setFromAxisAngle(_yAxis, yaw);
            _tmpScale.set(scaleX, houseScaleY, scaleZ);
            const worldMat = new THREE.Matrix4().compose(_tmpPos, _tmpQuat, _tmpScale);
            downloadedHousePlacements.set(String(plotNo), {
                plotNo: String(plotNo),
                matrix: worldMat,
                position: _tmpPos.clone()
            });

            const pickHeight = downloadedHouseSize.y * houseScaleY;
            const pickProxy = new THREE.Mesh(
                new THREE.BoxGeometry(fitX, pickHeight, fitZ),
                new THREE.MeshBasicMaterial({visible:false})
            );
            pickProxy.rotation.y = yaw;
            pickProxy.position.y = pickHeight / 2;
            wrapper.add(pickProxy);
            wrapper.position.y = baseY;
            wrapper.userData = {plotNo, detail, status, baseColorHex:colorHex,
                baseColor:new THREE.Color(colorHex), defaultY:baseY, pWidth, pDepth,
                pHeight:pickHeight + baseY, parentGroup:plotGroup, styleKey:'downloaded'};
            return wrapper;
        }
        const colorThree = new THREE.Color(colorHex);
        const roofColor = colorThree.clone().multiplyScalar(0.70);
        const plinthH = 0.16;
        const yaw = roadFacingYaw(plotGroup, detail);
        const sideRoad = Math.abs(Math.sin(yaw)) > Math.abs(Math.cos(yaw));
        const fitW = sideRoad ? pDepth : pWidth;
        const fitD = sideRoad ? pWidth : pDepth;

        let mainMesh;
        let roofMesh = null;
        let totalH = plinthH + 1.2;
        let defaultY = 0;

        if (style === 'open') {
            // Open Residential Plot: Green lawn turf plinth + perimeter boundary walls + entry pillars
            const lawnH = 0.22;
            const lawnGeo = new THREE.BoxGeometry(fitW * 0.90, lawnH, fitD * 0.90);
            const lawnMat = new THREE.MeshStandardMaterial({
                color: 0x16a34a,
                roughness: 0.8,
                metalness: 0.05,
                emissive: 0x14532d,
                emissiveIntensity: 0.15
            });
            mainMesh = new THREE.Mesh(lawnGeo, lawnMat);
            defaultY = plinthH + lawnH / 2 + 0.08;
            mainMesh.position.y = defaultY;

            // Perimeter low boundary wall (0.35m high)
            const wallMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 });
            const wallThick = 0.12;
            const wallH = 0.35;
            const wL = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH, fitD * 0.88), wallMat);
            wL.position.set(-fitW * 0.44, wallH / 2 + lawnH / 2, 0);
            mainMesh.add(wL);

            const wR = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH, fitD * 0.88), wallMat);
            wR.position.set(fitW * 0.44, wallH / 2 + lawnH / 2, 0);
            mainMesh.add(wR);

            const wB = new THREE.Mesh(new THREE.BoxGeometry(fitW * 0.88, wallH, wallThick), wallMat);
            wB.position.set(0, wallH / 2 + lawnH / 2, -fitD * 0.44);
            mainMesh.add(wB);

            // Front entry gate posts with status beacon
            const postGeo = new THREE.BoxGeometry(0.28, 0.65, 0.28);
            const postMat = new THREE.MeshStandardMaterial({ color: colorThree, emissive: colorThree, emissiveIntensity: 0.3 });
            const pL = new THREE.Mesh(postGeo, postMat);
            pL.position.set(-fitW * 0.22, 0.32, fitD * 0.44);
            mainMesh.add(pL);

            const pR = new THREE.Mesh(postGeo, postMat);
            pR.position.set(fitW * 0.22, 0.32, fitD * 0.44);
            mainMesh.add(pR);

            totalH = plinthH + lawnH + 0.65;

        } else if (style === 'duplex') {
            // Contemporary 2-Tier Stacked Duplex with cantilever & rooftop pergola terrace
            const houseW = fitW * 0.74;
            const houseD = fitD * 0.70;
            const floor1H = 0.95;
            const floor2H = 0.90;

            const houseMat = new THREE.MeshStandardMaterial({
                color: colorThree,
                roughness: 0.48,
                metalness: 0.08,
                emissive: colorThree,
                emissiveIntensity: 0.14
            });

            // Ground Floor
            const f1Geo = new THREE.BoxGeometry(houseW, floor1H, houseD);
            mainMesh = new THREE.Mesh(f1Geo, houseMat);
            defaultY = plinthH + floor1H / 2 + 0.08;
            mainMesh.position.y = defaultY;

            // Cantilevered Upper Floor (shifted slightly)
            const f2Geo = new THREE.BoxGeometry(houseW * 0.82, floor2H, houseD * 0.82);
            const f2Mat = new THREE.MeshStandardMaterial({
                color: colorThree.clone().lerp(new THREE.Color(0xffffff), 0.25),
                roughness: 0.42,
                emissive: colorThree,
                emissiveIntensity: 0.12
            });
            const f2Mesh = new THREE.Mesh(f2Geo, f2Mat);
            f2Mesh.position.set(-houseW * 0.06, floor1H / 2 + floor2H / 2, -houseD * 0.06);
            f2Mesh.castShadow = true;
            mainMesh.add(f2Mesh);

            // Rooftop Pergola Beams
            const pergolaMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 });
            for (let i = -2; i <= 2; i++) {
                const b = new THREE.Mesh(new THREE.BoxGeometry(houseW * 0.65, 0.08, 0.08), pergolaMat);
                b.position.set(-houseW * 0.06, floor1H / 2 + floor2H + 0.40, -houseD * 0.06 + (i * houseD * 0.12));
                mainMesh.add(b);
            }

            // Glass Balcony Railing
            const glassMat = new THREE.MeshStandardMaterial({
                color: 0x38bdf8,
                roughness: 0.1,
                metalness: 0.7,
                transparent: true,
                opacity: 0.65
            });
            const bal = new THREE.Mesh(new THREE.BoxGeometry(houseW * 0.78, 0.32, 0.04), glassMat);
            bal.position.set(0, floor1H / 2 + 0.16, houseD / 2 + 0.02);
            mainMesh.add(bal);

            // Panoramic Front Window
            const winMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x38bdf8, emissiveIntensity: 0.3 });
            const win = new THREE.Mesh(new THREE.BoxGeometry(houseW * 0.38, 0.55, 0.04), winMat);
            win.position.set(houseW * 0.15, 0, houseD / 2 + 0.02);
            mainMesh.add(win);

            totalH = plinthH + floor1H + floor2H + 0.5;

        } else if (style === 'bungalow') {
            // Classic Single-Floor Sprawling Estate Bungalow with Columned Veranda
            const houseW = fitW * 0.80;
            const houseD = fitD * 0.76;
            const houseH = 1.05;
            const roofH = 0.80;

            const houseMat = new THREE.MeshStandardMaterial({
                color: colorThree,
                roughness: 0.55,
                metalness: 0.05,
                emissive: colorThree,
                emissiveIntensity: 0.12
            });
            const houseGeo = new THREE.BoxGeometry(houseW, houseH, houseD);
            mainMesh = new THREE.Mesh(houseGeo, houseMat);
            defaultY = plinthH + houseH / 2 + 0.08;
            mainMesh.position.y = defaultY;

            // Wide Overhanging Hipped Tiled Roof
            const rGeo = new THREE.ConeGeometry(Math.sqrt(Math.pow(houseW * 0.62, 2) + Math.pow(houseD * 0.62, 2)), roofH, 4);
            rGeo.rotateY(Math.PI / 4);
            const rMat = new THREE.MeshStandardMaterial({
                color: roofColor,
                roughness: 0.45,
                emissive: roofColor,
                emissiveIntensity: 0.10
            });
            roofMesh = new THREE.Mesh(rGeo, rMat);
            roofMesh.position.set(0, houseH / 2 + roofH / 2, 0);
            roofMesh.castShadow = true;
            mainMesh.add(roofMesh);

            // Front Veranda Porch with 4 White Columns
            const colMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
            const colGeo = new THREE.CylinderGeometry(0.08, 0.08, houseH * 0.88, 8);
            for (let c = -1.5; c <= 1.5; c += 1.0) {
                const col = new THREE.Mesh(colGeo, colMat);
                col.position.set(c * (houseW * 0.22), -houseH * 0.06, houseD / 2 + 0.28);
                mainMesh.add(col);
            }
            // Veranda Roof Overhang
            const vRoof = new THREE.Mesh(new THREE.BoxGeometry(houseW * 0.84, 0.08, 0.38), rMat);
            vRoof.position.set(0, houseH / 2 - 0.02, houseD / 2 + 0.18);
            mainMesh.add(vRoof);

            // Front Arched Door
            const doorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
            const door = new THREE.Mesh(new THREE.BoxGeometry(houseW * 0.20, 0.68, 0.04), doorMat);
            door.position.set(0, -houseH / 2 + 0.34, houseD / 2 + 0.02);
            mainMesh.add(door);

            totalH = plinthH + houseH + roofH;

        } else {
            // Default 'villa': Architectural 2-story Villa with pitched roof & chimney
            const houseW = fitW * 0.72;
            const houseD = fitD * 0.68;
            const houseH = 1.35;
            const roofH = 1.05;

            const houseMat = new THREE.MeshStandardMaterial({
                color: colorThree,
                roughness: 0.52,
                metalness: 0.05,
                emissive: colorThree,
                emissiveIntensity: 0.14,
                transparent: true,
                opacity: 0.96,
                depthWrite: true
            });
            const houseGeo = new THREE.BoxGeometry(houseW, houseH, houseD);
            mainMesh = new THREE.Mesh(houseGeo, houseMat);
            defaultY = plinthH + houseH / 2 + 0.08;
            mainMesh.position.y = defaultY;

            // Pitched Hip Roof
            const roofRadius = Math.sqrt(Math.pow(houseW * 0.58, 2) + Math.pow(houseD * 0.58, 2));
            const roofGeo = new THREE.ConeGeometry(roofRadius, roofH, 4);
            roofGeo.rotateY(Math.PI / 4);
            const rMat = new THREE.MeshStandardMaterial({
                color: roofColor,
                roughness: 0.45,
                metalness: 0.05,
                emissive: roofColor,
                emissiveIntensity: 0.08,
                transparent: true,
                opacity: 0.96,
                depthWrite: true
            });
            roofMesh = new THREE.Mesh(roofGeo, rMat);
            roofMesh.position.set(0, houseH / 2 + roofH / 2, 0);
            roofMesh.castShadow = true;
            roofMesh.renderOrder = 21;
            mainMesh.add(roofMesh);

            // Door
            const doorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });
            const door = new THREE.Mesh(new THREE.BoxGeometry(houseW * 0.24, 0.75, 0.06), doorMat);
            door.position.set(0, -houseH / 2 + 0.38, houseD / 2 + 0.03);
            mainMesh.add(door);

            // Windows
            const winMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, roughness: 0.2, metalness: 0.6, emissive: 0x38bdf8, emissiveIntensity: 0.25 });
            const winL = new THREE.Mesh(new THREE.BoxGeometry(houseW * 0.20, 0.42, 0.05), winMat);
            winL.position.set(-houseW * 0.27, -0.05, houseD / 2 + 0.03);
            mainMesh.add(winL);
            const winR = new THREE.Mesh(new THREE.BoxGeometry(houseW * 0.20, 0.42, 0.05), winMat);
            winR.position.set(houseW * 0.27, -0.05, houseD / 2 + 0.03);
            mainMesh.add(winR);

            // Chimney
            const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.60, 0.32), new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 }));
            chimney.position.set(houseW * 0.24, houseH / 2 + roofH * 0.52, -houseD * 0.15);
            mainMesh.add(chimney);

            totalH = plinthH + houseH + roofH;
        }

        mainMesh.rotation.y = yaw;
        mainMesh.castShadow = true;
        mainMesh.receiveShadow = true;
        mainMesh.renderOrder = 20;

        mainMesh.userData = {
            plotNo,
            detail,
            status,
            baseColorHex: colorHex,
            baseColor: colorThree.clone(),
            roofColor: roofColor.clone(),
            roofMesh: roofMesh,
            defaultY: defaultY,
            pWidth,
            pDepth,
            pHeight: totalH,
            parentGroup: plotGroup,
            styleKey: style
        };
        if (roofMesh) roofMesh.userData = { plotNo, parentMesh: mainMesh };

        return mainMesh;
    }

    /**
     * Setup Streetlights along roads
     */
    function setupStreetLights() {
        if (!window.AVATAR3_STREETLIGHT_B64 || !THREE.GLTFLoader) return;
        const parse = b64 => new Promise((resolve, reject) => {
            const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
            new THREE.GLTFLoader().parse(bytes.buffer, '', gltf => resolve(gltf.scene), reject);
        });
        Promise.all([parse(window.AVATAR3_STREETLIGHT_B64), parse(window.AVATAR3_STREETLIGHT_FAR_B64)])
            .then(([near, far]) => {
                // Place 5.14m modern residential streetlamps cleanly on road grass verges
                // (never inside plots or blocking villa driveway aprons!), staggered along VX, H2 & Diagonal.
                const VX_ROADS = [-73.60, -57.65, -41.95, -25.95, -10.00, 5.90, 23.10, 41.10];
                const HZ_ROADS = [-36.25, 18.45];
                const nearJunction = (x, z) => {
                    for (const hz of HZ_ROADS) {
                        if (Math.abs(z - hz) < 4.8) return true;
                    }
                    return false;
                };
                const usedVergeKeys = new Set();
                const addVergeLamp = (key, pos, yaw) => {
                    if (usedVergeKeys.has(key)) return;
                    usedVergeKeys.add(key);
                    streetLightPlacements.push({ plotNo: key, position: pos, yaw });
                };

                // 1. N-S avenues (VX) — placed on alternating plot-side grass verge (1.50 units off centerline)
                const rows = new Map();
                Object.entries(plotGroups).forEach(([plotNo, group]) => {
                    const nPlot = Number(plotNo);
                    if (nPlot >= 1 && nPlot <= 6) return;
                    const yaw = roadFacingYaw(group, getPlotDetails(plotNo));
                    const direction = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
                    if (Math.abs(direction.x) < Math.abs(direction.z)) return;
                    const bestRx = VX_ROADS.reduce((a, b) => Math.abs(b - group.position.x) < Math.abs(a - group.position.x) ? b : a, VX_ROADS[0]);
                    const side = group.position.x < bestRx ? -1 : 1;
                    const rowKey = `${bestRx}:${side}`;
                    if (!rows.has(rowKey)) rows.set(rowKey, []);
                    rows.get(rowKey).push({ plotNo, group, bestRx, side, order: group.position.z });
                });
                rows.forEach((row, rowKey) => {
                    row.sort((a, b) => a.order - b.order || Number(a.plotNo) - Number(b.plotNo));
                    row.forEach((item, index) => {
                        if (index % 2) return;
                        const data = plotMeshes[item.plotNo]?.userData;
                        const zPos = item.group.position.z + (data ? data.pDepth * 0.5 : 2.1);
                        if (nearJunction(item.bestRx, zPos)) return;
                        const xPos = item.bestRx + item.side * 1.50;
                        // Face lamp arm inward toward road centerline
                        addVergeLamp(`V:${rowKey}:${item.plotNo}`, new THREE.Vector3(xPos, 0.085, zPos), item.side < 0 ? Math.PI / 2 : -Math.PI / 2);
                    });
                });

                // 2. H2 East-West Spine verges (skipping VX intersections)
                for (let x = -50.5; x <= 34.0; x += 15.8) {
                    if (VX_ROADS.some(rx => Math.abs(x - rx) < 5.0)) continue;
                    addVergeLamp(`H2N:${Math.round(x)}`, new THREE.Vector3(x, 0.085, 18.45 - 1.50), 0);
                    addVergeLamp(`H2S:${Math.round(x)}`, new THREE.Vector3(x + 7.8, 0.085, 18.45 + 1.50), Math.PI);
                }

                // 3. Diagonal East Entrance Boulevard verges (facing inward over asphalt)
                const dYaw = Math.atan2(24.71, 48.0);
                const dUx = Math.cos(dYaw), dUz = -Math.sin(dYaw);
                const dNx = Math.sin(dYaw), dNz = Math.cos(dYaw);
                [50.0, 61.5, 81.5].forEach((dx, idx) => {
                    const dz = 18.01 - 0.5148 * (dx - 44.0);
                    const sgn = idx % 2 === 0 ? -1 : 1;
                    const px = dx + dNx * sgn * 1.72;
                    const pz = dz + dNz * sgn * 1.72;
                    const faceYaw = Math.atan2(-dNx * sgn, -dNz * sgn);
                    addVergeLamp(`DG:${idx}`, new THREE.Vector3(px, 0.085, pz), faceYaw);
                });

                streetLightGroup = new THREE.Group();
                streetLightGroup.name = 'DownloadedStreetLights';
                layoutWorldGroup.add(streetLightGroup);
                [near, far].forEach((model, level) => {
                    const bounds = new THREE.Box3().setFromObject(model);
                    const center = bounds.getCenter(new THREE.Vector3());
                    const scale = 2.65 / bounds.getSize(new THREE.Vector3()).y;
                    const normalization = new THREE.Matrix4().makeScale(scale, scale, scale);
                    normalization.multiply(new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z));
                    model.updateMatrixWorld(true);
                    model.traverse(object => {
                        if (!object.isMesh) return;
                        const material = object.material.clone();
                        if (material.emissive && material.emissive.getHex() !== 0) streetLightEmissiveMaterials.push(material);
                        const mesh = new THREE.InstancedMesh(object.geometry, material, streetLightPlacements.length);
                        mesh.name = `StreetLamp-${level}-${object.name}`;
                        mesh.castShadow = false;
                        mesh.receiveShadow = true;
                        // Instance matrices change with LOD; disable the single-source bounding sphere.
                        mesh.frustumCulled = false;
                        mesh.count = 0;
                        streetLightGroup.add(mesh);
                        streetLightBatches.push({mesh, level, source:normalization.clone().multiply(object.matrixWorld)});
                    });
                });
                updateStreetLightGlow();
                updateStreetLightDetail(true);
            }).catch(error => console.error('Downloaded street lamps could not load:', error));
    }

    function updateStreetLightGlow() {
        streetLightEmissiveMaterials.forEach(material => {
            material.emissive.set(0xffdf9e);
            material.emissiveIntensity = currentLightingMode === 'night' ? 2.5 : currentLightingMode === 'sunset' ? 1.3 : .15;
        });
    }

    function updateStreetLightDetail(force = false) {
        if (!streetLightGroup) return;
        const now = performance.now();
        const streetThrottle = isLowPowerDevice ? 500 : 350;
        if (!force && now - lastStreetLightUpdate < streetThrottle) return;
        lastStreetLightUpdate = now;
        layoutWorldGroup.updateMatrixWorld(true);
        const ranked = streetLightPlacements.map(item => ({...item,
            distance:item.position.clone().applyMatrix4(layoutWorldGroup.matrixWorld).distanceTo(camera.position)}))
            .sort((a, b) => a.distance - b.distance);
        const nearCap = isLowPowerDevice ? 6 : 16;
        const nearby = new Set(ranked.filter(item => item.distance < 90).slice(0, nearCap).map(item => item.plotNo));
        streetLightBatches.forEach(batch => {
            let count = 0;
            streetLightPlacements.forEach(item => {
                if ((batch.level === 0) !== nearby.has(item.plotNo)) return;
                const matrix = metricPropMatrix(item.position, item.yaw);
                batch.mesh.setMatrixAt(count++, matrix.multiply(batch.source));
            });
            batch.mesh.count = count;
            batch.mesh.instanceMatrix.needsUpdate = true;
        });
    }

    function loadFortunerTemplate() {
        if (fortunerTemplatePromise) return fortunerTemplatePromise;
        if (!THREE.GLTFLoader) return Promise.resolve(null);
        fortunerTemplatePromise = new Promise((resolve, reject) => {
            const parseB64 = () => {
                if (!window.AVATAR3_CAR_B64) return resolve(null);
                const bytes = Uint8Array.from(atob(window.AVATAR3_CAR_B64), c => c.charCodeAt(0));
                new THREE.GLTFLoader().parse(bytes.buffer, '', gltf => resolve(gltf.scene), reject);
            };
            if (window.AVATAR3_CAR_B64) { parseB64(); return; }
            const script = document.createElement('script');
            script.src = 'downloaded_car_data.js';
            script.onload = parseB64;
            script.onerror = () => reject(new Error('Detailed car asset could not load. Keep downloaded_car_data.js beside the HTML.'));
            document.body.appendChild(script);
        }).catch(err => { console.error('Detailed car could not load:', err); return null; });
        return fortunerTemplatePromise;
    }

    function prepareFortunerClone(source) {
        const car = source.clone();
        const bounds = new THREE.Box3().setFromObject(car);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        const dimensions = new THREE.Group();
        dimensions.scale.set(1.88 / size.x, 1.78 / size.y, 4.78 / size.z);
        dimensions.position.y = 0.05;
        car.position.set(-center.x, -bounds.min.y, -center.z);
        dimensions.add(car);
        const wheels = [];
        let hMat = null, tMat = null;
        car.traverse(object => {
            if (!object.isMesh) return;
            object.castShadow = false; object.receiveShadow = true;
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            materials.forEach(material => {
                const name = String(material.name || '').toLowerCase();
                if (name.includes('glass') || name.includes('tintedglass')) {
                    material.transmission = 0; material.transparent = true; material.opacity = 0.56;
                    material.depthWrite = false; material.roughness = 0.08; material.metalness = 0.65;
                    material.envMapIntensity = 1.35;
                } else if (name.includes('paint') || name.includes('body') || name.includes('coat')) {
                    material.envMapIntensity = 1.15;
                    if (typeof material.roughness === 'number') material.roughness = Math.min(material.roughness, 0.24);
                } else if (name.includes('chrome') || name.includes('metal') || name.includes('rim') || name.includes('alloy')) {
                    material.envMapIntensity = 1.10;
                }
                if (name.includes('headlight')) hMat = material;
                if (name.includes('brakelight')) tMat = material;
            });
        });
        dimensions.updateMatrixWorld(true);
        const carAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(car.getWorldQuaternion(new THREE.Quaternion()));
        car.traverse(object => {
            if (!/^Wheel(Front|Rear)[LR]$/.test(object.name)) return;
            object.userData.spinAxis = carAxis.clone().applyQuaternion(object.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
            wheels.push(object);
        });
        return { dimensions, wheels, headlightMat: hMat, taillightMat: tMat };
    }

    /**
     * Setup Exactly ONE Roaming Car Touring the Entire Layout on Black Roads
     */
    function setupSingleRoamingCar() {
        const group = new THREE.Group();
        group.name = 'RealisticRoamingCar';
        const heading = new THREE.Group();
        heading.name = 'CarHeading';
        group.add(heading);
        // Cancel the map's non-uniform calibration BEFORE rotating the vehicle.
        // The outer group handles route positions; this child handles the heading.
        group.scale.set(1 / (calibration.scale * calibration.width), 1 / calibration.scale,
            1 / (calibration.scale * calibration.depth));
        group.userData = { wheels: [], heading, wheelRadius: .39 };
        loadFortunerTemplate().then(source => {
            if (!source) return;
            const prep = prepareFortunerClone(source);
            heading.add(prep.dimensions);
            if (prep.headlightMat) headlightMat = prep.headlightMat;
            if (prep.taillightMat) taillightMat = prep.taillightMat;
            group.userData.wheels.push(...prep.wheels);
            group.userData.modelLoaded = true;
            group.userData.worldDimensions = { length: 4.78, width: 1.88, height: 1.78 };
            applyLightingMode(currentLightingMode);
        });

        // Continuous closed-loop route visiting EVERY road corridor across the layout (staying strictly on asphalt).
        const VX = { V0: -73.60, V1: -57.65, V2: -41.95, V3: -25.95, V4: -10.00, V5: 5.90, V6: 23.10, V7: 41.10 };
        const HZ = { H1: -36.25, H2: 18.45 };
        const diagPt = xVal => ({ x: xVal, z: 18.01 - 0.5148 * (xVal - 44.0) });
        const diagEnd = diagPt(91.0);
        const p1Junc = { x: 72.10, z: 3.54 };
        const p1Park1End = { x: 76.95, z: 12.95 };
        const wholeLayoutWaypoints = [];
        const pushPt = (x, z) => {
            const last = wholeLayoutWaypoints[wholeLayoutWaypoints.length - 1];
            if (last && Math.hypot(x - last.x, z - last.z) < 0.05) return;
            wholeLayoutWaypoints.push({ x, z });
        };
        const pushSpur = (sx, sz, ex, ez, r = 0.30) => {
            const dx = ex - sx, dz = ez - sz;
            const len = Math.hypot(dx, dz) || 1;
            const ux = dx / len, uz = dz / len;
            const rx = -uz, rz = ux;
            const tip = Math.max(0.4, len - r);
            const tx = sx + ux * tip, tz = sz + uz * tip;
            pushPt(sx + rx * r, sz + rz * r);
            pushPt(tx + rx * r, tz + rz * r);
            for (const ang of [Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75]) {
                pushPt(tx + ux * Math.sin(ang) * r + rx * Math.cos(ang) * r,
                    tz + uz * Math.sin(ang) * r + rz * Math.cos(ang) * r);
            }
            pushPt(tx - rx * r, tz - rz * r);
            pushPt(sx - rx * r, sz - rz * r);
            pushPt(sx, sz);
        };

        // Start at H2 x V1 -> tour V1, V0, H1, V2, Curve A, V3, H2, V4..V7, Diagonal Entrance & Plot 1 / Park-1!
        pushPt(VX.V1, HZ.H2);
        pushPt(VX.V1, HZ.H1);
        pushSpur(VX.V1, HZ.H1, VX.V1, -55.4);                       // V1 North
        pushPt(VX.V0, HZ.H1);
        pushSpur(VX.V0, HZ.H1, VX.V0, -55.4);                       // V0 (Park-4 corridor)
        pushSpur(VX.V0, HZ.H1, -78.4, HZ.H1, 0.24);                 // H1 West Gate stub
        pushPt(VX.V1, HZ.H1);
        pushPt(VX.V2, HZ.H1);
        pushSpur(VX.V2, HZ.H1, VX.V2, -55.4);                       // V2 North
        pushSpur(VX.V2, HZ.H1, VX.V2, 43.8);                        // V2 Middle (H1->H2) & South end
        pushPt(-30.4, HZ.H1);                                       // H1 -> Curve A
        pushPt(-27.8, -35.8);
        pushPt(-26.3, -34.2);
        pushPt(VX.V3, -31.8);                                       // Curve A into V3 North
        pushPt(VX.V3, HZ.H2);
        pushSpur(VX.V3, HZ.H2, VX.V3, 52.0);                        // V3 South
        pushPt(VX.V2, HZ.H2);
        pushPt(VX.V1, HZ.H2);
        pushSpur(VX.V1, HZ.H2, VX.V1 + 0.15, 22.3, 0.24);           // V1 South Park-2 stub
        pushPt(VX.V2, HZ.H2);
        pushPt(VX.V3, HZ.H2);
        pushPt(VX.V4, HZ.H2);
        pushSpur(VX.V4, HZ.H2, VX.V4, -29.0);                       // V4 North
        pushSpur(VX.V4, HZ.H2, VX.V4, 55.2);                        // V4 South
        pushPt(VX.V5, HZ.H2);
        pushSpur(VX.V5, HZ.H2, VX.V5, -29.0);                       // V5 North
        pushSpur(VX.V5, HZ.H2, VX.V5, 53.6);                        // V5 South
        pushPt(VX.V6, HZ.H2);
        pushSpur(VX.V6, HZ.H2, VX.V6, -29.0);                       // V6 North
        pushSpur(VX.V6, HZ.H2, VX.V6, 49.0);                        // V6 South
        pushPt(VX.V7, HZ.H2);
        pushSpur(VX.V7, HZ.H2, VX.V7, -29.2);                       // V7 North
        pushSpur(VX.V7, HZ.H2, VX.V7, 44.2);                        // V7 South
        pushPt(43.2, 18.42);
        pushPt(p1Junc.x, p1Junc.z);
        pushSpur(p1Junc.x, p1Junc.z, p1Park1End.x, p1Park1End.z, 0.26); // Plot 1 / Park-1 divider road
        pushSpur(p1Junc.x, p1Junc.z, diagEnd.x, diagEnd.z, 0.30);       // Diagonal East Entrance Gate
        pushPt(43.2, 18.42);
        pushPt(VX.V7, HZ.H2);
        pushPt(VX.V6, HZ.H2);
        pushPt(VX.V5, HZ.H2);
        pushPt(VX.V4, HZ.H2);
        pushPt(VX.V3, HZ.H2);
        pushPt(VX.V2, HZ.H2);

        singleCarMesh = group;
        singleCarMesh.position.set(wholeLayoutWaypoints[0].x, .06 / calibration.scale, wholeLayoutWaypoints[0].z);
        layoutWorldGroup.add(singleCarMesh);

        singleCarState = {
            mesh: singleCarMesh,
            waypoints: wholeLayoutWaypoints,
            targetIndex: 1,
            speed: 8.5, // metres per second (~30.6 km/h) touring all layout roads
            currentYaw: Math.PI
        };

        console.log('2025 Toyota Fortuner tours every layout road continuously.');
    }

    function computeRoadSpawnSpot(plotNo, group, detail) {
        const yaw = roadFacingYaw(group, detail);
        const dirX = Math.sin(yaw), dirZ = Math.cos(yaw);
        const px = group.position.x, pz = group.position.z;
        const nPlot = Number(plotNo);
        const VX = [-73.60, -57.65, -41.95, -25.95, -10.00, 5.90, 23.10, 41.10];
        const HZ = [-36.25, 18.45];

        if (nPlot >= 1 && nPlot <= 6) {
            const diagYaw = Math.atan2(24.71, 48.0);
            const ux = Math.cos(diagYaw), uz = -Math.sin(diagYaw);
            const sx = Math.sin(diagYaw), sz = Math.cos(diagYaw);
            const proj = (px - 44.0) * ux + (pz - 18.01) * uz;
            return { pos: new THREE.Vector3(44.0 + proj * ux + sx * 0.78, 0.055, 18.01 + proj * uz + sz * 0.78), yaw: Math.atan2(ux, uz) };
        }
        if (Math.abs(dirX) >= Math.abs(dirZ)) {
            let bestRx = VX[0], bestDist = Infinity;
            for (const rx of VX) {
                const d = Math.abs(rx - px);
                if ((rx - px) * dirX > 0 && d < bestDist) { bestDist = d; bestRx = rx; }
            }
            if (!Number.isFinite(bestDist)) bestRx = VX.reduce((a, b) => Math.abs(b - px) < Math.abs(a - px) ? b : a, VX[0]);
            const sideSign = px < bestRx ? -1 : 1;
            return { pos: new THREE.Vector3(bestRx + sideSign * 0.72, 0.055, pz), yaw: sideSign < 0 ? 0 : Math.PI };
        }
        const bestRz = HZ.reduce((a, b) => Math.abs(b - pz) < Math.abs(a - pz) ? b : a, HZ[0]);
        const sideSignZ = pz < bestRz ? -1 : 1;
        return { pos: new THREE.Vector3(px, 0.055, bestRz + sideSignZ * 0.72), yaw: sideSignZ < 0 ? Math.PI / 2 : -Math.PI / 2 };
    }

    function refreshSimulatorHud() {
        const walkBtn = document.getElementById('threeWalkModeBtn');
        const guideBar = document.getElementById('threeSimControlsBar');
        const touchPad = document.getElementById('threeSimTouchPad');
        const guideDefault = document.getElementById('threeControlsGuide');
        const touchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

        if (walkBtn) {
            walkBtn.classList.toggle('active', simMode !== 'orbit');
            walkBtn.innerHTML = simMode === 'orbit'
                ? '<i class="fa-solid fa-person-walking"></i><span>Walk Layout</span>'
                : '<i class="fa-solid fa-xmark"></i><span>Exit Walk View</span>';
        }
        if (touchPad) touchPad.hidden = simMode === 'orbit' || !touchDevice;
        if (guideDefault) guideDefault.style.display = simMode === 'orbit' ? '' : 'none';
        if (guideBar) {
            guideBar.hidden = simMode === 'orbit';
            if (simMode === 'walk') {
                guideBar.innerHTML = '<strong>Walk Mode:</strong> <b>W A S D</b> Move &bull; <b>Shift</b> Run &bull; <b>Move Mouse</b> Look Around &bull; <b>Esc</b> Exit';
            }
        }
    }

    function enterWalkMode(startPos, startYaw) {
        if (!camera || !controls || !layoutWorldGroup) return;
        if (simMode === 'orbit') {
            savedOrbitState = { pos: camera.position.clone(), target: controls.target.clone() };
        }
        isCameraAnimating = false;
        isAutoRotating = false;
        controls.enabled = false;
        hideHoverTooltip();
        hidePlotModal();

        if (startPos) {
            simPlayerPos.copy(startPos);
            simYaw = startYaw || 0;
        } else {
            layoutWorldGroup.updateMatrixWorld(true);
            let localSpawn = new THREE.Vector3(-25.95, 0, 18.45);
            let localYaw = Math.PI * 0.45;
            if (selectedPlotNo && plotGroups[selectedPlotNo]) {
                const grp = plotGroups[selectedPlotNo];
                const spot = computeRoadSpawnSpot(selectedPlotNo, grp, getPlotDetails(selectedPlotNo));
                localSpawn = spot.pos.clone().add(new THREE.Vector3(Math.sin(spot.yaw) * 2.2, 0, Math.cos(spot.yaw) * 2.2));
                localYaw = spot.yaw + Math.PI;
            }
            const worldSpawn = localSpawn.applyMatrix4(layoutWorldGroup.matrixWorld);
            simPlayerPos.set(worldSpawn.x, 1.75, worldSpawn.z);
            simYaw = localYaw + THREE.MathUtils.degToRad(calibration.rotation);
        }
        simPlayerPos.y = 1.75;
        simPitch = -0.05;
        simMode = 'walk';
        camera.rotation.order = 'YXZ';
        updatePlotLabels();
        refreshSimulatorHud();
        try { Promise.resolve(renderer?.domElement?.requestPointerLock?.()).catch(() => {}); } catch (_) {}
    }

    function exitWalkMode() {
        if (simMode === 'orbit') return;
        simMode = 'orbit';
        Object.keys(simKeys).forEach(k => delete simKeys[k]);
        if (document.pointerLockElement === renderer?.domElement) {
            try { document.exitPointerLock?.(); } catch (_) {}
        }
        if (camera && controls) {
            camera.rotation.order = 'XYZ';
            controls.enabled = true;
            if (savedOrbitState) {
                camera.position.copy(savedOrbitState.pos);
                controls.target.copy(savedOrbitState.target);
            }
            controls.update();
        }
        updatePlotLabels();
        refreshSimulatorHud();
    }

    function updateSimulator(dt) {
        if (simMode !== 'walk') return;
        const fwd = (simKeys.KeyW || simKeys.ArrowUp ? 1 : 0) - (simKeys.KeyS || simKeys.ArrowDown ? 1 : 0);
        const strafe = (simKeys.KeyD || simKeys.ArrowRight ? 1 : 0) - (simKeys.KeyA || simKeys.ArrowLeft ? 1 : 0);
        const speed = (simKeys.ShiftLeft || simKeys.ShiftRight) ? 12.5 : 6.2;
        const moveLen = Math.hypot(fwd, strafe);
        if (moveLen > 0) {
            const fx = -Math.sin(simYaw), fz = -Math.cos(simYaw);
            const rx = Math.cos(simYaw), rz = -Math.sin(simYaw);
            const vx = (fx * fwd + rx * strafe) / moveLen;
            const vz = (fz * fwd + rz * strafe) / moveLen;
            simPlayerPos.x = THREE.MathUtils.clamp(simPlayerPos.x + vx * speed * dt, -340, 340);
            simPlayerPos.z = THREE.MathUtils.clamp(simPlayerPos.z + vz * speed * dt, -340, 340);
        }
        simPlayerPos.y = 1.75;
        camera.position.copy(simPlayerPos);
        camera.rotation.set(simPitch, simYaw, 0, 'YXZ');
    }

    function setupWalkSimulator() {
        const walkBtn = document.getElementById('threeWalkModeBtn');
        const touchPad = document.getElementById('threeSimTouchPad');

        walkBtn?.addEventListener('click', () => {
            if (simMode === 'orbit') enterWalkMode();
            else exitWalkMode();
        });

        touchPad?.querySelectorAll('[data-key]').forEach(btn => {
            const code = btn.dataset.key;
            const setDown = v => { simKeys[code] = v; };
            btn.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); setDown(true); });
            btn.addEventListener('pointerup', () => setDown(false));
            btn.addEventListener('pointercancel', () => setDown(false));
            btn.addEventListener('pointerleave', () => setDown(false));
        });

        window.addEventListener('keydown', e => {
            if (!isActive || simMode === 'orbit') return;
            const tag = e.target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
                simKeys[e.code] = true;
                if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
            } else if (e.code === 'Escape' && document.pointerLockElement !== renderer?.domElement) {
                exitWalkMode();
            }
        });

        window.addEventListener('keyup', e => {
            delete simKeys[e.code];
        });

        let lastCursor = null;
        const resetCursor = () => { lastCursor = null; };
        window.addEventListener('mousemove', e => {
            if (!isActive || simMode !== 'walk') { resetCursor(); return; }
            let dx = 0, dy = 0;
            if (document.pointerLockElement === renderer?.domElement) {
                dx = e.movementX || 0;
                dy = e.movementY || 0;
            } else if (e.target === renderer?.domElement) {
                if (lastCursor) {
                    dx = e.clientX - lastCursor.x;
                    dy = e.clientY - lastCursor.y;
                }
                lastCursor = { x: e.clientX, y: e.clientY };
            } else {
                resetCursor();
                return;
            }
            if (Math.abs(dx) > 180 || Math.abs(dy) > 180) return;
            simYaw -= dx * 0.0036;
            simPitch = THREE.MathUtils.clamp(simPitch - dy * 0.0028, -1.1, 1.1);
        });
        window.addEventListener('blur', () => {
            Object.keys(simKeys).forEach(k => delete simKeys[k]);
            resetCursor();
        });
    }

    function lerpAngle(start, end, amount) {
        let diff = (end - start) % (Math.PI * 2);
        if (diff < -Math.PI) diff += Math.PI * 2;
        if (diff > Math.PI) diff -= Math.PI * 2;
        return start + diff * amount;
    }

    /**
     * Animate Single Car Movement and Wheel Rotations
     */
    function updateSingleCar(deltaTime) {
        if (!singleCarState) return;
        const dt = Math.min(deltaTime, 0.05);
        const v = singleCarState;

        const targetWp = v.waypoints[v.targetIndex];
        const mesh = v.mesh;
        const dx = targetWp.x - mesh.position.x;
        const dz = targetWp.z - mesh.position.z;
        const dist = Math.hypot(dx, dz);
        const dirLocalX = dist > 0 ? dx / dist : 0;
        const dirLocalZ = dist > 0 ? dz / dist : 0;
        const routeScale = Math.hypot(dirLocalX * calibration.scale * calibration.width,
            dirLocalZ * calibration.scale * calibration.depth) || 1;
        const step = v.speed * dt / routeScale;

        if (dist <= step * 1.2 || dist < 0.6) {
            mesh.position.x = targetWp.x;
            mesh.position.z = targetWp.z;
            v.targetIndex = (v.targetIndex + 1) % v.waypoints.length;
        } else {
            const dirX = dx / dist;
            const dirZ = dz / dist;
            const targetYaw = Math.atan2(dx * calibration.width, dz * calibration.depth);
            v.currentYaw = lerpAngle(v.currentYaw, targetYaw, Math.min(dt * 10.0, 0.45));
            mesh.userData.heading.rotation.y = v.currentYaw;

            mesh.position.x += dirX * step;
            mesh.position.z += dirZ * step;
            mesh.position.y = .06 / calibration.scale;
        }

        // Rotate wheels
        if (mesh.userData && mesh.userData.wheels) {
            mesh.userData.wheels.forEach(tire => {
                tire.rotateOnAxis(tire.userData.spinAxis, step * routeScale / mesh.userData.wheelRadius);
            });
        }
    }

    /**
     * Setup Ground Highlight Beacon Ring
     */
    function setupBeacon() {
        const ringGeo = new THREE.RingGeometry(2.5, 3.4, 32);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85
        });
        beaconRing = new THREE.Mesh(ringGeo, ringMat);
        beaconRing.rotation.x = -Math.PI / 2;
        beaconRing.position.y = 0.15;
        beaconRing.visible = false;
        layoutWorldGroup.add(beaconRing);

        beaconLight = new THREE.PointLight(0x38bdf8, 0, 40);
        beaconLight.position.y = 6;
        layoutWorldGroup.add(beaconLight);
    }

    /**
     * Main Render Loop
     */
    function constrainCameraAboveGround() {
        if (!camera || !controls) return;
        // Panning must never move the orbit pivot or camera below the terrain.
        if (controls.target.y < 0) {
            camera.position.y -= controls.target.y;
            controls.target.y = 0;
        }
        camera.position.y = Math.max(camera.position.y, 2);
    }

    function startAnimationLoop() {
        if (animFrameId) cancelAnimationFrame(animFrameId);
        lastFrameTime = performance.now();

        function animate() {
            if (!isActive) return;
            animFrameId = requestAnimationFrame(animate);

            const now = performance.now();
            const delta = Math.min((now - lastFrameTime) / 1000, 0.1);
            lastFrameTime = now;

            // Move the single car across the layout
            updateSingleCar(delta);

            if (simMode !== 'orbit') {
                updateSimulator(delta);
            } else {
                // Smooth camera glide
                if (isCameraAnimating) {
                    cameraAnimProgress += CAMERA_ANIM_SPEED;
                    if (cameraAnimProgress >= 1) {
                        cameraAnimProgress = 1;
                        isCameraAnimating = false;
                    }
                    const t = 1 - Math.pow(1 - cameraAnimProgress, 3);
                    camera.position.lerpVectors(cameraStartPos, cameraEndPos, t);
                    if (controls) controls.target.lerpVectors(targetStartPos, targetEndPos, t);
                }

                if (isAutoRotating && !isCameraAnimating && controls) {
                    controls.autoRotate = true;
                    controls.autoRotateSpeed = 1.2;
                } else if (controls) {
                    controls.autoRotate = false;
                }

                if (controls) controls.update();
                constrainCameraAboveGround();
            }

            // Beacon pulsing
            if (beaconRing && beaconRing.visible) {
                const s = window.matchMedia('(prefers-reduced-motion: reduce)').matches?1:1 + Math.sin(performance.now() * 0.003) * 0.15;
                beaconRing.scale.set(s, s, 1);
            }

            // Gentle pond fountain spray & expanding concentric ripple animation
            if (parkFountainSpray && parkFountainRipple && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                const tSec = now * 0.001;
                const sp = 0.94 + Math.sin(tSec * 4.2) * 0.08;
                parkFountainSpray.scale.set(sp, 0.95 + Math.cos(tSec * 5.0) * 0.06, sp);
                const rPhase = (tSec * 0.65) % 1.0;
                const rScale = 0.72 + rPhase * 1.15;
                parkFountainRipple.scale.set(rScale, rScale, 1);
                parkFountainRipple.material.opacity = (1.0 - rPhase) * 0.52;
            }

            updatePlotLabels();
            if (sunMarker && sunMarker.visible) sunMarker.position.copy(camera.position).addScaledVector(sunMarker.userData.direction,1800);
            updateHouseDetailLevels();
            updateStreetLightDetail();
            if (renderer && scene && camera) {
                renderer.render(scene, camera);
            }
        }

        animate();
    }

    const houseWorldPosition = new THREE.Vector3();
    function buildHouseInstancedBatches() {
        if (!layoutWorldGroup || !downloadedHouseTemplate) return;
        if (houseInstancedGroup) {
            layoutWorldGroup.remove(houseInstancedGroup);
            houseInstancedGroup.traverse(obj => { if (obj.isInstancedMesh) obj.dispose && obj.dispose(); });
        }
        houseInstancedGroup = new THREE.Group();
        houseInstancedGroup.name = 'InstancedLuxuryHouses';
        houseInstancedGroup.visible = !isLayoutOnly;
        layoutWorldGroup.add(houseInstancedGroup);
        houseMedBatches = [];
        houseFarBatches = [];

        const maxInstances = Math.max(downloadedHousePlacements.size, Object.keys(plotMeshes).length, 1);
        const createBatches = (template, targetArray, label, castShadow) => {
            if (!template) return;
            template.updateMatrixWorld(true);
            template.traverse(object => {
                if (!object.isMesh) return;
                const mat = object.material;
                const mesh = new THREE.InstancedMesh(object.geometry, mat, maxInstances);
                mesh.name = `${label}-${object.name}`;
                mesh.castShadow = castShadow;
                mesh.receiveShadow = true;
                mesh.frustumCulled = false;
                mesh.renderOrder = String(mat.name || '').includes('06_-_Default') ? 22 : 20;
                mesh.count = 0;
                houseInstancedGroup.add(mesh);
                targetArray.push({ mesh, source: object.matrixWorld.clone() });
            });
        };

        createBatches(downloadedHouseTemplate, houseMedBatches, 'HouseMed', true);
        if (downloadedHouseFarTemplate) {
            createBatches(downloadedHouseFarTemplate, houseFarBatches, 'HouseFar', false);
        }
        updateHouseDetailLevels(true);
        if (renderer) renderer.shadowMap.needsUpdate = true;
    }

    function updateHouseDetailLevels(force = false) {
        if (!camera || !scene || !houseInstancedGroup || !downloadedHousePlacements.size) return;
        const now = performance.now();
        if (!force && now - lastHouseLodUpdate < 220 && camera.position.distanceTo(lastHouseLodCamPos) < 2.5) return;
        lastHouseLodUpdate = now;
        lastHouseLodCamPos.copy(camera.position);

        const nearby = [];
        downloadedHousePlacements.forEach((item, plotNo) => {
            if (!plotGroups[plotNo]?.visible) return;
            houseWorldPosition.copy(item.position).applyMatrix4(layoutWorldGroup.matrixWorld);
            nearby.push({ item, distance: camera.position.distanceTo(houseWorldPosition) });
        });
        nearby.sort((a, b) => a.distance - b.distance);

        const hasFar = houseFarBatches.length > 0;
        const medCap = isLowPowerDevice ? 18 : 72;
        const medSet = new Set();
        const farSet = new Set();
        nearby.forEach(({ item, distance }) => {
            if (!hasFar || (distance < 520 && medSet.size < medCap)) {
                medSet.add(item.plotNo);
            } else {
                farSet.add(item.plotNo);
            }
        });

        houseMedBatches.forEach(batch => {
            let count = 0;
            downloadedHousePlacements.forEach(item => {
                if (!medSet.has(item.plotNo)) return;
                _tmpBatchMat.multiplyMatrices(item.matrix, batch.source);
                batch.mesh.setMatrixAt(count++, _tmpBatchMat);
            });
            batch.mesh.count = count;
            batch.mesh.instanceMatrix.needsUpdate = true;
        });

        houseFarBatches.forEach(batch => {
            let count = 0;
            downloadedHousePlacements.forEach(item => {
                if (!farSet.has(item.plotNo)) return;
                _tmpBatchMat.multiplyMatrices(item.matrix, batch.source);
                batch.mesh.setMatrixAt(count++, _tmpBatchMat);
            });
            batch.mesh.count = count;
            batch.mesh.instanceMatrix.needsUpdate = true;
        });
    }

    /**
     * Camera Animation Helper
     */
    function animateCameraTo(newCamPos, newTargetPos) {
        if (!camera || !controls) return;
        cameraStartPos = camera.position.clone();
        cameraEndPos = newCamPos.clone();
        targetStartPos = controls.target.clone();
        targetEndPos = newTargetPos.clone();
        cameraAnimProgress = 0;
        isCameraAnimating = true;
    }

    /**
     * Select Plot: Focus Camera, Highlight Beacon, Open Details Modal
     */
    function selectPlot(plotNo, smoothFocus = true) {
        if (isClubhousePlot(plotNo)) {
            if (smoothFocus && plotGroups['6']) {
                const worldPos = new THREE.Vector3();
                plotGroups['6'].getWorldPosition(worldPos);
                animateCameraTo(worldPos.clone().add(new THREE.Vector3(24, 24, 34)), worldPos);
            }
            return;
        }
        const btn = plotButtons[plotNo];
        if (!btn) return;

        selectedPlotNo = plotNo;
        const u = btn.userData;
        const group = plotGroups[plotNo];

        if (beaconRing && group) {
            beaconRing.position.set(group.position.x, 0.15, group.position.z);
            beaconRing.visible = true;
            beaconLight.position.set(group.position.x, 7, group.position.z);
            beaconLight.color.set(u.statusHex);
            beaconLight.intensity = 2.5;
        }

        // Camera flight to plot
        if (smoothFocus && group) {
            const worldPos = new THREE.Vector3();
            group.getWorldPosition(worldPos);
            const camOffset = new THREE.Vector3(16, 24, 24);
            animateCameraTo(worldPos.clone().add(camOffset), worldPos);
        }

        populateReferenceDrawer(u.detail, plotNo, u.status, u.statusHex);
        document.getElementById('threeInspectDrawer')?.classList.remove('open');
        showPlotModal(u.detail, plotNo, u.status, u.statusHex);
        const appearance=document.querySelector('#threeInspectDetailsBody .house-style-section');
        if(appearance) { const fold=document.createElement('details'); fold.className='rt-appearance'; const title=document.createElement('summary'); title.textContent='Illustrative house style'; fold.append(title,appearance); document.getElementById('modalBody').appendChild(fold); }
    }

    /**
     * Show Plot Details Modal Card
     */
    function showPlotModal(detail, plotNo, status, statusColor) {
        if (typeof openPlotModal === 'function') { openPlotModal(plotNo); return; }
        const modal = document.getElementById('plotDetailsModal');
        if (!modal) return;

        document.getElementById('modalPlotTitle').textContent = `Plot #${plotNo}`;
        const statusBadge = document.getElementById('modalPlotStatus');
        statusBadge.textContent = status;
        statusBadge.style.background = statusColor;

        const size = detail.plot_size ? `${detail.plot_size} Sq. Yds` : '200.00 Sq. Yds';
        const sqMtr = detail.extent_sq_mtrs ? `(${detail.extent_sq_mtrs} Sq. Mtrs)` : '(167.22 Sq. Mtrs)';
        document.getElementById('modalPlotArea').textContent = size;
        document.getElementById('modalPlotSqMtr').textContent = sqMtr;

        const facing = detail.facing || 'East';
        document.getElementById('modalPlotFacing').textContent = `${facing} Facing`;

        document.getElementById('modalDimN').textContent = detail.dim_north || "36' 0\"";
        document.getElementById('modalDimS').textContent = detail.dim_south || "36' 0\"";
        document.getElementById('modalDimE').textContent = detail.dim_east || "50' 0\"";
        document.getElementById('modalDimW').textContent = detail.dim_west || "50' 0\"";

        const custRow = document.getElementById('modalCustomerRow');
        if (detail.customer_name && detail.customer_name.trim().length > 0) {
            custRow.style.display = 'flex';
            document.getElementById('modalCustomerName').textContent = detail.customer_name;
        } else {
            custRow.style.display = 'none';
        }

        modal.classList.add('show');
    }

    function hidePlotModal() {
        const modal = document.getElementById('plotDetailsModal');
        if (modal) modal.classList.remove('show');
        if (beaconRing) beaconRing.visible = false;
        if (beaconLight) beaconLight.intensity = 0;
        selectedPlotNo = null;
    }

    /**
     * Hover Tooltip
     */
    function showHoverTooltip(userData, clientX, clientY) {
        const tooltip = document.getElementById('threePlotTooltip');
        if (!tooltip) return;

        const d = userData.detail || {};
        const plotNo = userData.plotNo;
        const status = userData.status;
        const color = userData.statusHex;
        const size = d.plot_size ? `${d.plot_size} Sq. Yds` : '200 Sq. Yds';
        const facing = d.facing || 'East';

        tooltip.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px;">
                <span style="font-weight: 800; font-size: 13px; color: #fff;">Plot #${plotNo}</span>
                <span style="font-size: 9.5px; font-weight: 700; padding: 2px 6px; border-radius: 4px; background: #24443a; color: #dce9d5;">${status}</span>
            </div>
            <div style="font-size: 11px; color: #94a3b8; line-height: 1.4;">
                <div>📐 ${size} &bull; 🧭 ${facing}</div>
            </div>
            <div style="font-size: 9.5px; color: #38bdf8; margin-top: 4px; font-weight: 600;">
                <i class="fa-solid fa-hand-pointer"></i> Click house to view details
            </div>
        `;

        tooltip.style.position = 'fixed';
        tooltip.style.left = `${clientX + 16}px`;
        tooltip.style.top = `${clientY + 16}px`;
        tooltip.style.display = 'block';
    }

    function hideHoverTooltip() {
        const tooltip = document.getElementById('threePlotTooltip');
        if (tooltip) tooltip.style.display = 'none';
    }

    /**
     * Filter Plots (All, Available, Sold, Mortgage)
     */
    const pendingFilterFades=new Map();let filterFadeFrame=null;
    function fadeFilterMaterial(material,target) {
        if(material.userData.filterOpacityTarget===target) return;
        material.userData.filterOpacityTarget=target;
        if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){material.opacity=target;return;}
        pendingFilterFades.set(material,{from:material.opacity,to:target,start:performance.now()});
        if(filterFadeFrame!==null)return;
        const tick=now=>{for(const [m,fade] of pendingFilterFades){const progress=Math.min(1,(now-fade.start)/150);m.opacity=fade.from+(fade.to-fade.from)*progress;if(progress===1)pendingFilterFades.delete(m);}filterFadeFrame=pendingFilterFades.size?requestAnimationFrame(tick):null;};
        filterFadeFrame=requestAnimationFrame(tick);
    }
    function filterPlots(status) {
        activeFilterStatus = String(status || 'ALL').toUpperCase();

        Object.keys(plotButtons).forEach(pNo => {
            const btn = plotButtons[pNo];
            const mesh = plotMeshes[pNo];
            if (!btn) return;

            const plotStatus = String(btn.userData.status || '').toUpperCase();
            let match = false;
            if (activeFilterStatus === 'ALL') {
                match = true;
            } else if (activeFilterStatus === plotStatus || (activeFilterStatus === 'AVAILABLE' && ['MORTGAGE', 'RESALE'].includes(plotStatus))) {
                match = true;
            }

            const finder=window.smartFinderPlotNumbers;
            const finderMatch=!Array.isArray(finder) || finder.includes(String(pNo));
            const facing=window.avatar3FacingPlotNumbers;
            const facingMatch=!Array.isArray(facing) || facing.includes(String(pNo));
            const result=match && facingMatch && finderMatch && (!window.avatar3SearchPlotNumber || String(pNo)===String(window.avatar3SearchPlotNumber));
            btn.visible = Array.isArray(facing) || match;
            fadeFilterMaterial(btn.material,result ? 1 : .25);
            if (plotGroups[pNo]) {
                const group=plotGroups[pNo];group.userData.filterMatch=result;
                group.visible=(Array.isArray(facing) || (match && finderMatch)) && !isLayoutOnly;
                group.traverse(object=>{if(object.isMesh && object.material){
                    if(result && !object.userData.filterMaterial)return;
                    if(!object.userData.filterMaterial){object.material=Array.isArray(object.material)?object.material.map(m=>m.clone()):object.material.clone();object.userData.filterMaterial=true;}
                    const materials=Array.isArray(object.material)?object.material:[object.material];materials.forEach(m=>{m.userData.baseOpacity??=m.opacity;m.transparent=true;fadeFilterMaterial(m,m.userData.baseOpacity*(result?1:.25));});
                }});
            }
        });
        updateHouseDetailLevels(true);
    }

    /**
     * Mouse & Click Interaction Setup
     */
    function setupEventListeners(container) {
        const raycaster = new THREE.Raycaster();
        const mouse = new THREE.Vector2();

        function getCanvasCoords(e) {
            const rect = container.getBoundingClientRect();
            return {
                x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
                y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
                clientX: e.clientX,
                clientY: e.clientY
            };
        }

        // Touch uses a screen-space label target and full plot geometry.
        // Desktop keeps its existing exact raycast and hover behavior.
        let touchStart=null, lastTouchTap=0;
        const activeTouches=new Set();
        function pickTouchPlot(e) {
            const rect=renderer.domElement.getBoundingClientRect();
            camera.updateMatrixWorld();
            scene.updateMatrixWorld(true);
            let nearest=null, nearestDistance=24;
            for(const [plotNo,label] of Object.entries(plotButtons)) {
                if(!label.visible || !plotGroups[plotNo]?.visible || plotGroups[plotNo]?.userData?.filterMatch===false) continue;
                const point=label.getWorldPosition(new THREE.Vector3()).project(camera);
                if(point.z < -1 || point.z > 1 || Math.abs(point.x)>1 || Math.abs(point.y)>1) continue;
                const x=rect.left+(point.x+1)*rect.width/2;
                const y=rect.top+(1-point.y)*rect.height/2;
                const distance=Math.hypot(e.clientX-x,e.clientY-y);
                if(distance<nearestDistance) {nearestDistance=distance;nearest=plotNo;}
            }
            if(nearest) return nearest;
            mouse.set(((e.clientX-rect.left)/rect.width)*2-1,-((e.clientY-rect.top)/rect.height)*2+1);
            raycaster.setFromCamera(mouse,camera);
            const targets=[],owners=new Map();
            for(const [plotNo,group] of Object.entries(plotGroups)) {
                if(!group.visible || group.userData?.filterMatch===false) continue;
                group.traverseVisible(object=>{
                    if(object.isMesh || object.isSprite) {targets.push(object);owners.set(object,plotNo);}
                });
            }
            const hit=raycaster.intersectObjects(targets,false)[0];
            return hit ? owners.get(hit.object) : null;
        }
        let simTouchLook = null;
        const isSimActive = () => typeof simMode !== 'undefined' && simMode !== 'orbit';
        container.addEventListener('pointerdown',e=>{
            if(e.pointerType==='mouse' || e.target!==renderer.domElement) return;
            if (isSimActive()) { simTouchLook = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
            activeTouches.add(e.pointerId);
            if(activeTouches.size!==1) {touchStart=null;return;}
            touchStart={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
        });
        container.addEventListener('pointermove',e=>{
            if (isSimActive() && simTouchLook?.id === e.pointerId) {
                const dx = e.clientX - simTouchLook.x, dy = e.clientY - simTouchLook.y;
                simTouchLook.x = e.clientX; simTouchLook.y = e.clientY;
                simYaw -= dx * 0.0045;
                simPitch = THREE.MathUtils.clamp(simPitch - dy * 0.0035, -1.1, 1.1);
                return;
            }
            if(touchStart?.id===e.pointerId && Math.hypot(e.clientX-touchStart.x,e.clientY-touchStart.y)>10) touchStart.moved=true;
        });
        container.addEventListener('pointerup',e=>{
            if(e.pointerType==='mouse') return;
            if (simTouchLook?.id === e.pointerId) simTouchLook = null;
            if (isSimActive()) return;
            const tap=touchStart?.id===e.pointerId && !touchStart.moved && activeTouches.size===1;
            activeTouches.delete(e.pointerId);touchStart=null;
            lastTouchTap=Date.now();
            if(!tap) return;
            const plotNo=pickTouchPlot(e);
            if(plotNo) selectPlot(plotNo,true);
        });
        container.addEventListener('pointercancel',e=>{if(simTouchLook?.id===e.pointerId)simTouchLook=null;activeTouches.delete(e.pointerId);touchStart=null;lastTouchTap=Date.now();});

        container.addEventListener('mousemove', (e) => {
            if (isSimActive()) { hideHoverTooltip(); container.style.cursor = 'crosshair'; return; }
            const c = getCanvasCoords(e);
            mouse.x = c.x;
            mouse.y = c.y;

            raycaster.setFromCamera(mouse, camera);
            const targets = [];
            Object.values(plotGroups).filter(group => group.visible && group.userData?.filterMatch!==false).forEach(group => group.traverseVisible(object => {
                if ((object.isMesh && !object.userData.sharedHouseGeometry) || object.isSprite) targets.push(object);
            }));
            const hits = raycaster.intersectObjects(targets, false);

            if (hits.length > 0) {
                const hitObj = hits[0].object;
                const plotNo = hitObj.userData.plotNo;
                if (plotNo) {
                    container.style.cursor = 'pointer';
                    const btn = plotButtons[plotNo];
                    if (hoveredButton !== btn) {
                        if (hoveredButton) scalePlotLabel(hoveredButton);
                        hoveredButton = btn;
                        if (btn) scalePlotLabel(btn);
                    }
                    showHoverTooltip(hitObj.userData, c.clientX, c.clientY);
                    return;
                }
            }

            container.style.cursor = 'grab';
            if (hoveredButton) {
                scalePlotLabel(hoveredButton);
                hoveredButton = null;
            }
            hideHoverTooltip();
        });

        container.addEventListener('mouseleave', () => {
            if (hoveredButton) {
                scalePlotLabel(hoveredButton);
                hoveredButton = null;
            }
            hideHoverTooltip();
        });

        container.addEventListener('click', (e) => {
            if(Date.now()-lastTouchTap<700) return;
            if (isSimActive() && document.pointerLockElement !== renderer?.domElement) {
                try { Promise.resolve(renderer?.domElement?.requestPointerLock?.()).catch(() => {}); } catch (_) {}
            }
            const c = getCanvasCoords(e);
            mouse.x = c.x;
            mouse.y = c.y;

            raycaster.setFromCamera(mouse, camera);
            if (isSimActive()) return;
            const targets = [];
            Object.values(plotGroups).filter(group => group.visible && group.userData?.filterMatch!==false).forEach(group => group.traverseVisible(object => {
                if ((object.isMesh && !object.userData.sharedHouseGeometry) || object.isSprite) targets.push(object);
            }));
            const hits = raycaster.intersectObjects(targets, false);

            if (hits.length > 0) {
                const plotNo = hits[0].object.userData.plotNo;
                if (plotNo) {
                    selectPlot(plotNo, true);
                }
            }
        });

        // Window resize
        window.addEventListener('resize', () => {
            const w = container.clientWidth || window.innerWidth;
            const h = container.clientHeight || (window.innerHeight - 64);
            if (w === 0 || h === 0) return;
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
        });
    }

    /**
     * UI Buttons and Controls
     */
    function loadDownloadedHouse() {
        if (!window.AVATAR3_DOWNLOADED_HOUSE_B64 || !THREE.GLTFLoader) return;
        const parseModel = encoded => new Promise((resolve, reject) => {
            const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
            new THREE.GLTFLoader().parse(bytes.buffer, '', gltf => resolve(gltf.scene), reject);
        });
        Promise.all([
            parseModel(window.AVATAR3_DOWNLOADED_HOUSE_B64),
            Promise.resolve(null),
            window.AVATAR3_DOWNLOADED_HOUSE_FAR_B64 ? parseModel(window.AVATAR3_DOWNLOADED_HOUSE_FAR_B64) : Promise.resolve(null)
        ]).then(([model, full, far]) => {
            const bounds = new THREE.Box3().setFromObject(model);
            downloadedHouseSize = bounds.getSize(new THREE.Vector3());
            const center = bounds.getCenter(new THREE.Vector3());
            model.position.set(-center.x, -bounds.min.y, -center.z);
            downloadedHouseTemplate = new THREE.Group();
            downloadedHouseTemplate.add(model);
            polishHouseTemplate(downloadedHouseTemplate, false, false);
            if (far) {
                const farBounds = new THREE.Box3().setFromObject(far);
                const farCenter = farBounds.getCenter(new THREE.Vector3());
                far.position.set(-farCenter.x, -farBounds.min.y, -farCenter.z);
                far.traverse(object => { if (object.isMesh) { object.userData.distantHouse = true; object.userData.farHouse = true; } });
                downloadedHouseFarTemplate = new THREE.Group();
                downloadedHouseFarTemplate.add(far);
                polishHouseTemplate(downloadedHouseFarTemplate, true, false);
            }
            if (full) {
                const fullBounds = new THREE.Box3().setFromObject(full);
                const fullCenter = fullBounds.getCenter(new THREE.Vector3());
                downloadedHouseSize = fullBounds.getSize(new THREE.Vector3());
                full.position.set(-fullCenter.x, -fullBounds.min.y, -fullCenter.z);
                downloadedHouseFullTemplate = new THREE.Group();
                downloadedHouseFullTemplate.add(full);
                polishHouseTemplate(downloadedHouseFullTemplate, false, true);
            }
            globalDefaultStyle = 'downloaded';
            Object.keys(plotMeshes).forEach(plotNo => {
                if (isClubhousePlot(plotNo)) return;
                customPlotStyles[plotNo] = 'downloaded';
                rebuildPlotModel(plotNo, 'downloaded', false, false);
            });
            buildHouseInstancedBatches();
            try { localStorage.setItem('avatar3_house_styles_v1', JSON.stringify(customPlotStyles)); } catch (_) {}
            if (selectedPlotNo && plotMeshes[selectedPlotNo]) {
                const data = plotMeshes[selectedPlotNo].userData;
                populateReferenceDrawer(data.detail, selectedPlotNo, data.status, data.baseColorHex);
            }
        }).catch(error => console.error('Downloaded house could not be loaded:', error));
    }

    function loadFullHouseOnDemand() {
        if (fullHouseRequested || !downloadedHouseTemplate) return;
        fullHouseRequested = true;
        const script = document.createElement('script');
        script.src = 'downloaded_house_full_data.js';
        script.onload = () => {
            const bytes = Uint8Array.from(atob(window.AVATAR3_DOWNLOADED_HOUSE_FULL_B64), c => c.charCodeAt(0));
            new THREE.GLTFLoader().parse(bytes.buffer, '', gltf => {
                const model = gltf.scene;
                const bounds = new THREE.Box3().setFromObject(model);
                const center = bounds.getCenter(new THREE.Vector3());
                model.position.set(-center.x, -bounds.min.y, -center.z);
                downloadedHouseFullTemplate = new THREE.Group();
                downloadedHouseFullTemplate.add(model);
                Object.keys(plotMeshes).forEach(plotNo => {
                    if (plotMeshes[plotNo].userData.styleKey === 'downloaded') rebuildPlotModel(plotNo, 'downloaded', false, false);
                });
                delete window.AVATAR3_DOWNLOADED_HOUSE_FULL_B64;
                script.remove();
            }, error => console.error('Close-up house could not load:', error));
        };
        script.onerror = () => console.error('Close-up house asset could not load.');
        document.head.appendChild(script);
    }

    function setupUI() {
        setupReferenceControls();
        loadDownloadedHouse();
        // Lighting Buttons
        document.querySelectorAll('.btn-light-mode').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.btn-light-mode').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                applyLightingMode(btn.dataset.mode);
            });
        });

        // Reset View
        const resetBtn = document.getElementById('threeResetViewBtn');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                window.reset3DCamera();
            });
        }

        // Auto Orbit
        const orbitBtn = document.getElementById('threeAutoRotateBtn');
        if (orbitBtn) {
            orbitBtn.addEventListener('click', () => {
                isAutoRotating = !isAutoRotating;
                orbitBtn.classList.toggle('active', isAutoRotating);
            });
        }

        // Status Filters
        document.querySelectorAll('.three-filter-pill').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.three-filter-pill').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                filterPlots(btn.dataset.status);
            });
        });

        // The same action supports Enter and the visible touch-friendly button.
        const searchInput=document.getElementById('plotSearchInput');
        function submitPlotSearch() {
            const plotNo=searchInput.value.trim();
            if(plotButtons[plotNo]) {searchInput.blur();selectPlot(plotNo,true);}
            else {searchInput.style.outline='2px solid #ef4444';setTimeout(()=>searchInput.style.outline='none',1200);}
        }
        searchInput?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();submitPlotSearch();}});
        document.getElementById('plotSearchSubmit')?.addEventListener('click',submitPlotSearch);

        // Close Modal
        const closeBtn = document.getElementById('modalCloseBtn');
        if (closeBtn) {
            closeBtn.addEventListener('click', hidePlotModal);
        }

        // Download Proper 3D File (.GLB)
        const downloadBtn = document.getElementById('btnDownloadGLB');
        if (downloadBtn) {
            downloadBtn.addEventListener('click', download3DModelGLB);
        }

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') hidePlotModal();
        });
    }

    /**
     * Export & Download Complete 3D Architectural Scene as binary .GLB file
     */
    function download3DModelGLB() {
        const btn = document.getElementById('btnDownloadGLB');
        if (typeof THREE.GLTFExporter === 'undefined') {
            alert('GLTFExporter is loading, please try again in a moment.');
            return;
        }

        if (btn) btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Downloading 3D...';

        // 1. Direct download of the verified complete 3D GLB model
        const downloadLink = document.createElement('a');
        downloadLink.href = 'avatar3_3d_layout.glb';
        downloadLink.download = 'avatar3_3d_layout.glb';
        downloadLink.style.display = 'none';
        document.body.appendChild(downloadLink);
        downloadLink.click();
        document.body.removeChild(downloadLink);

        setTimeout(() => {
            if (btn) btn.innerHTML = '<i class="fa-solid fa-cube"></i> 3D File (.GLB)';
        }, 1200);
    }





    function populateReferenceDrawer(detail, plotNo, status, colorHex) {
        const drawer = document.getElementById('threeInspectDrawer');
        if (!drawer) return;

        const size = (!detail || !detail.plot_size || detail.plot_size === 'N/A') ? 'N/A' : detail.plot_size + ' Sq. Yards';
        const facing = (detail && detail.facing) ? detail.facing : 'N/A';
        const refName = (detail && detail.reference_name) ? detail.reference_name : 'ASPIREALTY';
        const dimN = (detail && detail.dim_north) ? detail.dim_north : '-';
        const dimS = (detail && detail.dim_south) ? detail.dim_south : '-';
        const dimE = (detail && detail.dim_east) ? detail.dim_east : '-';
        const dimW = (detail && detail.dim_west) ? detail.dim_west : '-';

        const titleEl = document.getElementById('threeInspectPlotTitle');
        if (titleEl) {
            titleEl.innerHTML = `
                <span>Plot #${plotNo}</span>
                <span class="status-badge" style="--badge-color: ${colorHex}; --badge-glow: ${colorHex}; font-size: 10.5px; padding: 2px 8px;">${status}</span>
            `;
        }

        const bodyEl = document.getElementById('threeInspectDetailsBody');
        if (bodyEl) {
            bodyEl.innerHTML = `
                <div class="detail-row" style="padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; justify-content: space-between; font-size: 12px;">
                    <span style="color: var(--text-secondary);">Plot Area</span>
                    <strong style="color: var(--text-primary); font-weight: 700;">${size}</strong>
                </div>
                <div class="detail-row" style="padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; justify-content: space-between; font-size: 12px;">
                    <span style="color: var(--text-secondary);">Facing</span>
                    <strong style="color: var(--text-primary); font-weight: 700;">${facing}</strong>
                </div>
                <div class="detail-row" style="padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; justify-content: space-between; font-size: 12px;">
                    <span style="color: var(--text-secondary);">Reference</span>
                    <strong style="color: #60a5fa; font-weight: 700;">${refName}</strong>
                </div>
                <div style="margin-top: 8px; font-size: 11px; color: var(--text-secondary);">
                    <div style="font-weight: 600; margin-bottom: 4px; color: #94a3b8;">Dimensions:</div>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; font-size: 11px; background: rgba(0,0,0,0.25); padding: 6px; border-radius: 6px;">
                        <div>N: <strong style="color: #fff;">${dimN}</strong></div>
                        <div>S: <strong style="color: #fff;">${dimS}</strong></div>
                        <div>E: <strong style="color: #fff;">${dimE}</strong></div>
                        <div>W: <strong style="color: #fff;">${dimW}</strong></div>
                    </div>
                </div>

                <!-- 3D House Customization Section -->
                <div class="house-style-section">
                    <div class="house-style-title">
                        <span><i class="fa-solid fa-house-chimney" style="color: #38bdf8;"></i> House Style Customizer</span>
                        <span style="font-size: 9.5px; color: #94a3b8;">Real-Time 3D</span>
                    </div>
                    <div class="house-style-grid">
                        <div class="house-style-card ${(customPlotStyles[plotNo] || globalDefaultStyle) === 'downloaded' ? 'active' : ''}" data-style="downloaded" title="Modern Luxury Villa Architecture">
                            <i class="fa-solid fa-house house-style-icon"></i>
                            <div class="house-style-name">Luxury Villa</div>
                            <div class="house-style-desc">Modern Luxury Design</div>
                        </div>
                        <div class="house-style-card ${(customPlotStyles[plotNo] || globalDefaultStyle || 'villa') === 'villa' ? 'active' : ''}" data-style="villa" title="Modern Villa with pitched hip roof & panoramic windows">
                            <i class="fa-solid fa-hotel house-style-icon"></i>
                            <div class="house-style-name">Modern Villa</div>
                            <div class="house-style-desc">Gabled Roof & Porch</div>
                        </div>
                        <div class="house-style-card ${(customPlotStyles[plotNo] || globalDefaultStyle) === 'duplex' ? 'active' : ''}" data-style="duplex" title="Contemporary Duplex with cantilevered floor & rooftop pergola">
                            <i class="fa-solid fa-building house-style-icon"></i>
                            <div class="house-style-name">Luxury Duplex</div>
                            <div class="house-style-desc">2-Tier & Pergola</div>
                        </div>
                        <div class="house-style-card ${(customPlotStyles[plotNo] || globalDefaultStyle) === 'bungalow' ? 'active' : ''}" data-style="bungalow" title="Sprawling Estate Bungalow with wrap-around columned veranda">
                            <i class="fa-solid fa-house-chimney-window house-style-icon"></i>
                            <div class="house-style-name">Bungalow</div>
                            <div class="house-style-desc">Porch & Columns</div>
                        </div>
                        <div class="house-style-card ${(customPlotStyles[plotNo] || globalDefaultStyle) === 'open' ? 'active' : ''}" data-style="open" title="Open Residential Plot with green turf lawn & boundary wall">
                            <i class="fa-solid fa-vector-square house-style-icon"></i>
                            <div class="house-style-name">Open Plot</div>
                            <div class="house-style-desc">Fenced Lawn Turf</div>
                        </div>
                    </div>
                    <div style="display: flex; gap: 6px; margin-top: 8px;">
                        <button class="three-drawer-btn" id="threeApplyStyleToAllBtn" style="background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.35); color: #7dd3fc; font-size: 10.5px; padding: 6px;">
                            <i class="fa-solid fa-city"></i> Apply Style to All 206 Plots
                        </button>
                    </div>
                </div>
            `;

            // Attach House Style click listeners
            bodyEl.querySelectorAll('.house-style-card').forEach(card => {
                card.addEventListener('click', () => {
                    const newStyle = card.dataset.style;
                    bodyEl.querySelectorAll('.house-style-card').forEach(c => c.classList.remove('active'));
                    card.classList.add('active');
                    rebuildPlotModel(plotNo, newStyle);
                });
            });

            const applyAllBtn = document.getElementById('threeApplyStyleToAllBtn');
            if (applyAllBtn) {
                applyAllBtn.onclick = () => {
                    const activeCard = bodyEl.querySelector('.house-style-card.active');
                    const st = activeCard ? activeCard.dataset.style : 'villa';
                    applyHouseStyleToAll(st);
                };
            }
        }

        const openFullModalBtn = document.getElementById('threeOpenFullPlotModalBtn');
        if (openFullModalBtn) {
            openFullModalBtn.onclick = () => {
                if (typeof openPlotModal === 'function') {
                    openPlotModal(plotNo);
                }
            };
        }

        const view2DBtn = document.getElementById('threeViewIn2DBtn');
        if (view2DBtn) {
            view2DBtn.onclick = () => {
                document.getElementById('btnSchematicView').click();
                if (typeof focusOnPlot === 'function') {
                    focusOnPlot(plotNo);
                }
                if (typeof openPlotModal === 'function') {
                    openPlotModal(plotNo);
                }
            };
        }

        // Used only to assemble the optional appearance controls; details open directly.
    }

    function rebuildPlotModel(plotNo, styleKey, animate = true, persist = true) {
        if (isClubhousePlot(plotNo)) return;
        const oldMesh = plotMeshes[plotNo];
        const group = plotGroups[plotNo];
        if (!oldMesh || !group) return;

        customPlotStyles[plotNo] = styleKey;
        if (persist) { try { localStorage.setItem('avatar3_house_styles_v1', JSON.stringify(customPlotStyles)); } catch (_) {} }
        houseLods.delete(String(plotNo));
        if (styleKey !== 'downloaded') {
            downloadedHousePlacements.delete(String(plotNo));
            updateHouseDetailLevels(true);
        }
        if (renderer) renderer.shadowMap.needsUpdate = true;
        const u = oldMesh.userData;

        // Animate out scale
        group.remove(oldMesh);

        const geometries = new Set(), materials = new Set();
        oldMesh.traverse(object => {
            if (object.geometry && !object.userData.sharedHouseGeometry) geometries.add(object.geometry);
            if (object.material) materials.add(object.material);
        });
        geometries.forEach(geometry => geometry.dispose());
        materials.forEach(material => material.dispose());

        const newMesh = createPlotArchitectureMesh(plotNo, u.detail, u.status, u.baseColorHex, u.pWidth, u.pDepth, styleKey, group);

        newMesh.name = 'House-' + plotNo;
        newMesh.traverse(object => {
            if (object.isMesh) Object.assign(object.userData, { plotNo, detail: u.detail, status: u.status, statusHex: u.baseColorHex });
        });
        group.add(newMesh);
        plotMeshes[plotNo] = newMesh;

        // Update plot label height
        if (plotButtons[plotNo]) {
            plotButtons[plotNo].position.y = newMesh.userData.pHeight + 0.8;
        }
        if (styleKey === 'downloaded' && houseInstancedGroup && animate) {
            updateHouseDetailLevels(true);
        }

        // Quick pop-in animation
        if (!animate) return;
        newMesh.scale.set(0.2, 0.2, 0.2);
        let scale = 0.2;
        const growInterval = setInterval(() => {
            scale += 0.2;
            if (scale >= 1.0) {
                scale = 1.0;
                clearInterval(growInterval);
            }
            newMesh.scale.set(scale, scale, scale);
        }, 16);
    }

    function applyHouseStyleToAll(styleKey) {
        globalDefaultStyle = styleKey;
        Object.keys(plotMeshes).forEach(plotNo => {
            if (isClubhousePlot(plotNo)) return;
            rebuildPlotModel(plotNo, styleKey);
        });
        console.log(`✅ Applied architectural house style '${styleKey}' to all residential plots (Plot 6 Clubhouse preserved).`);
    }



    function setupReferenceControls() {
        document.getElementById('threeInspectCloseBtn')?.addEventListener('click', () => {
            document.getElementById('threeInspectDrawer').classList.remove('open');
        });


        const center = layoutFocusCenter;
        const factor = () => Math.max(1, calibration.scale);
        document.querySelectorAll('.btn-cam-preset').forEach(button => {
            button.addEventListener('click', () => {
                isAutoRotating = false;
                document.getElementById('threeAutoRotateBtn')?.classList.remove('active');
                document.querySelectorAll('.btn-cam-preset').forEach(b => b.classList.remove('active'));
                button.classList.add('active');
                const preset = (CAMERA_PRESETS[button.dataset.preset] || CAMERA_PRESETS.isometric).pos;
                animateCameraTo(fittedCameraPosition(preset), controls.target.clone());
            });
        });
        document.getElementById('threeToggleLayoutBtn')?.addEventListener('click', event => {
            groundMesh.visible = !groundMesh.visible;
            event.currentTarget.classList.toggle('active', groundMesh.visible);
        });

        document.getElementById('threeSoloLayoutBtn')?.addEventListener('click', event => {
            isLayoutOnly = !isLayoutOnly;
            Object.values(plotGroups).forEach(group => group.visible = !isLayoutOnly);
            if (houseInstancedGroup) houseInstancedGroup.visible = !isLayoutOnly;
            if (villaApronsGroup) villaApronsGroup.visible = !isLayoutOnly;
            if (!isLayoutOnly) filterPlots(activeFilterStatus);
            event.currentTarget.classList.toggle('active', isLayoutOnly);
        });
        let xray = false;
        document.getElementById('threeXRayBtn')?.addEventListener('click', event => {
            xray = !xray;
            Object.values(plotGroups).forEach(group => group.traverse(object => {
                if (!object.isMesh) return;
                object.material.transparent = xray;
                object.material.opacity = xray ? .25 : .96;
                object.material.depthWrite = !xray;
                object.material.needsUpdate = true;
            }));
            // X-ray must also remove the cached shadows from the opaque buildings.
            renderer.shadowMap.enabled = !xray;
            renderer.shadowMap.needsUpdate = true;
            lights.sun.castShadow = !xray;
            const shadowSurface = scene.getObjectByName('LayoutShadowSurface');
            if (shadowSurface) shadowSurface.visible = !xray;
            scene.traverse(object => {
                if (!object.isMesh) return;
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                materials.forEach(material => { if (material) material.needsUpdate = true; });
            });
            event.currentTarget.classList.toggle('active', xray);
        });
        document.getElementById('threeFullscreenBtn')?.addEventListener('click', async () => {
            const container = document.getElementById('threeMapContainer');
            try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else await container.requestFullscreen();
            } catch (error) { console.warn('Fullscreen unavailable:', error); }
        });
    }

    const calibrationDefaults = { scale: 1.94, width: 1.27, depth: 1.13, rotation: -7.6, east: 14, north: -25 };
    const calibrationLimits = { scale: [0.1, 5], width: [0.25, 3], depth: [0.25, 3], rotation: [-180, 180], east: [-600, 600], north: [-600, 600] };
    const calibrationStorageKey = 'avatar3_layout_calibration_v1';
    let calibration = { ...calibrationDefaults };
    try {
        const saved = JSON.parse(localStorage.getItem(calibrationStorageKey));
        if (saved && typeof saved === 'object') {
            for (const key of Object.keys(calibrationDefaults)) {
                if (typeof saved[key] === 'number' && Number.isFinite(saved[key])) {
                    const [min, max] = calibrationLimits[key];
                    calibration[key] = Math.max(min, Math.min(max, saved[key]));
                }
            }
        }
    } catch (_) { /* Storage may be unavailable for local file pages. */ }

    function applyCalibration() {
        if (!layoutWorldGroup) return;
        layoutWorldGroup.position.set(calibration.east, 0, -calibration.north);
        layoutWorldGroup.rotation.y = THREE.MathUtils.degToRad(calibration.rotation);
        layoutWorldGroup.scale.set(
            calibration.scale * calibration.width,
            calibration.scale,
            calibration.scale * calibration.depth
        );
        if (singleCarMesh) singleCarMesh.scale.set(1 / (calibration.scale * calibration.width),
            1 / calibration.scale, 1 / (calibration.scale * calibration.depth));
        layoutWorldGroup.updateMatrixWorld(true);
    }

    window.getAvatar3Calibration = () => ({ ...calibration });

    // A separate view owns the live scene; it never replaces the satellite map.
    window.activateAvatar3View = function(active) {
        isActive = active;
        if (!active) {
            exitWalkMode();
            if (animFrameId) cancelAnimationFrame(animFrameId);
            animFrameId = null;
            hideHoverTooltip();
            return;
        }
        if (!renderer) {
            initThreeScene();
            if (!uiReady) { setupUI(); uiReady = true; }
            filterPlots(activeFilterStatus);
        } else {
            const container = document.getElementById('threeCanvasContainer');
            camera.aspect = container.clientWidth / Math.max(container.clientHeight, 1);
            camera.updateProjectionMatrix();
            renderer.setSize(container.clientWidth, container.clientHeight);
            startAnimationLoop();
        }
    };
    window.setAvatar3StatusFilter = status => {
        activeFilterStatus=String(status || 'ALL').toUpperCase();
        if(renderer) filterPlots(activeFilterStatus);
    };
    window.setAvatar3FinderMatches = numbers => {
        window.smartFinderPlotNumbers=numbers;
        if (renderer) filterPlots(activeFilterStatus);
    };
    window.activate3DSatelliteView = active => {
        if (!active) window.activateAvatar3View(false);
    };
    window.zoom3DCamera = factor => {
        if (!camera || !controls) return;
        camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
        controls.update();
        constrainCameraAboveGround();
    };
    window.reset3DCamera = () => {
        if (!camera) return;
        const presetName = renderer.domElement.clientWidth <= 600 ? 'topDown' : 'isometric';
        document.querySelectorAll('.btn-cam-preset').forEach(button=>button.classList.toggle('active',button.dataset.preset===presetName));
        const preset = CAMERA_PRESETS[presetName];
        const target = layoutFocusCenter();
        animateCameraTo(fittedCameraPosition(preset.pos), controls.target.clone());
    };
    window.getAvatar3SceneState = () => ({
        active: isActive, plotCount: Object.keys(plotGroups).length,
        simMode,
        carPosition: singleCarMesh ? singleCarMesh.position.toArray() : null,
        cameraPosition: camera ? camera.position.toArray() : null
    });
    window.enterAvatar3WalkMode = () => enterWalkMode();
    window.exitAvatar3WalkMode = () => exitWalkMode();

    function setupSatelliteBackdrop() {
        // A single baked aerial surface prevents depth fighting and transparent sorting flicker.
        const aerial = window.AVATAR3_WIDE_AERIAL;
        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(aerial ? aerial.width : 1400, aerial ? aerial.depth : 933),
            new THREE.MeshBasicMaterial({
                color:0xffffff, side:THREE.DoubleSide,
                transparent:false, depthWrite:true, fog:false,
                polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1,
                toneMapped:false
            })
        );
        ground.rotation.x = -Math.PI/2;
        ground.position.set(aerial ? aerial.x : 0, -0.5, aerial ? aerial.z : 60);
        ground.name = 'Avatar3SatelliteTerrain';
        scene.add(ground);
        new THREE.TextureLoader().load(
            aerial ? aerial.texture : (window.AVATAR3_SATELLITE_TEXTURE || 'avatar3_satellite_ground.jpg'),
            texture => {
                texture.encoding = THREE.sRGBEncoding;
                texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
                texture.minFilter = THREE.LinearMipmapLinearFilter;
                texture.magFilter = THREE.LinearFilter;
                texture.generateMipmaps = true;
                ground.material.map = texture;
                ground.material.needsUpdate = true;
            }
        );
    }
    // Global helpers
    window.highlight3DPlotLocation=plotNo=>{
        selectedPlotNo=plotNo==null?null:String(plotNo);
        const group=plotGroups[selectedPlotNo];
        if(beaconRing){beaconRing.visible=Boolean(group);if(group){beaconRing.position.set(group.position.x,.15,group.position.z);beaconRing.material.color.set(0xf59e0b);}}
        if(beaconLight){beaconLight.intensity=group?2.5:0;if(group){beaconLight.position.set(group.position.x,7,group.position.z);beaconLight.color.set(0xf59e0b);}}
        updatePlotLabels();
    };
    window.select3DPlot = selectPlot;
    window.layoutWorldGroup = layoutWorldGroup;
    window.scene = scene;
    window.download3DModelGLB = download3DModelGLB;

})();
