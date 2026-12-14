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

    // Single Roaming Car State
    let singleCarMesh = null;
    let singleCarState = null;
    let headlightMat = null;
    let taillightMat = null;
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
     * Create compact plot number labels
     */
    function createPlotNumberSprite(plotNo, hexColor) {
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 80;
        const ctx = canvas.getContext('2d');

        // Light marker with dark type and a subtle status rim.
        ctx.beginPath();
        ctx.roundRect(6, 6, 116, 68, 12);
        ctx.fillStyle = hexColor || '#1E8A4C';
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 60px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(plotNo), 64, 41);
        const texture = new THREE.CanvasTexture(canvas);
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        if (THREE.sRGBEncoding) {
            texture.encoding = THREE.sRGBEncoding;
        }
        texture.needsUpdate = true;

        const material = new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthTest: false,
            depthWrite: false
        });
        const sprite = new THREE.Sprite(material);
        sprite.scale.set(2, 2, 1);
        sprite.renderOrder = 999;
        sprite.userData = { plotNo };
        return sprite;
    }

    function scalePlotLabel(label) {
        if (!camera || !renderer) return;
        const world = new THREE.Vector3();
        label.getWorldPosition(world);
        // Compact at overview distance; enlarge smoothly for close inspection.
        const depth = Math.max(.1, -world.clone().applyMatrix4(camera.matrixWorldInverse).z);
        const worldPerPixel = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
            / Math.max(renderer.domElement.clientHeight, 1);
        const projectedWidth = 2.4 * calibration.scale / worldPerPixel;
        const selected = selectedPlotNo!=null && String(selectedPlotNo) === String(label.userData.plotNo);
        const pixels = THREE.MathUtils.clamp(projectedWidth, selected ? 22 : 13.5, selected ? 42 : 36);
        const size = pixels * worldPerPixel;
        label.scale.set(size / Math.max(calibration.scale * calibration.width, .01),
            size * .625 / Math.max(calibration.scale, .01), 1);
    }
    function updatePlotLabels() {
        Object.values(plotButtons).forEach(label => {
            scalePlotLabel(label);
            label.visible = !isLayoutOnly && label.parent.visible;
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
        scene.background = new THREE.Color(0xb8d5ed);
        scene.fog = new THREE.Fog(0xb8d5ed, 4000, 9000);

        // 2. Camera
        camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 4000);
        camera.position.set(calibration.east+110*Math.max(1, calibration.scale), 95*Math.max(1, calibration.scale), -calibration.north+110*Math.max(1, calibration.scale));

        // 3. Renderer with alpha transparency support
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
        renderer.setClearColor(0x000000, 0);
        renderer.setSize(w, h);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = true;
        if (THREE.sRGBEncoding) {
            renderer.outputEncoding = THREE.sRGBEncoding;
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

        // 5. Lighting
        setupLighting();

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
        setupParkLawns();
        setupDownloadedLandscaping();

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

    /**
     * Setup Sun & Ambient Lighting
     */
    function setupLighting() {
        lights.ambient = new THREE.AmbientLight(0xffffff, 0.38);
        scene.add(lights.ambient);

        lights.sun = new THREE.DirectionalLight(0xffffff, 0.72);
        lights.sun.position.set(120, 220, 100);
        lights.sun.castShadow = true;
        lights.sun.shadow.mapSize.width = 2048;
        lights.sun.shadow.mapSize.height = 2048;
        lights.sun.shadow.camera.near = 10;
        lights.sun.shadow.camera.far = 700;
        const d = 320;
        lights.sun.shadow.camera.left = -d;
        lights.sun.shadow.camera.right = d;
        lights.sun.shadow.camera.top = d;
        lights.sun.shadow.camera.bottom = -d;
        lights.sun.shadow.bias = -0.0004;
        scene.add(lights.sun);

        lights.hemi = new THREE.HemisphereLight(0x87ceeb, 0x1e293b, 0.22);
        scene.add(lights.hemi);
    }

    function applyLightingMode(mode) {
        currentLightingMode = mode;
        if (renderer) renderer.shadowMap.needsUpdate = true;
        const palette = {
            day: { sky: 0xb8d5ed, ground: 0xffffff, hemi: .22 },
            sunset: { sky: 0xd98665, ground: 0xffb176, hemi: .20 },
            night: { sky: 0x071323, ground: 0x354c78, hemi: .12 }
        }[mode] || { sky: 0xb8d5ed, ground: 0xffffff, hemi: .22 };
        scene.background = new THREE.Color(palette.sky);
        scene.fog = new THREE.Fog(palette.sky, 4000, 9000);
        lights.hemi.intensity = palette.hemi;
        lights.hemi.color.set(palette.sky);

        if (mode === 'day') {
            lights.sun.intensity = 0.72;
            lights.sun.color.set(0xffffff);
            lights.sun.position.set(120, 220, 100);
            lights.ambient.intensity = 0.38;
            lights.ambient.color.set(0xffffff);
            if (headlightMat) headlightMat.emissiveIntensity = 1.0;
            if (taillightMat) taillightMat.emissiveIntensity = 1.0;
        } else if (mode === 'sunset') {
            lights.sun.intensity = 1.6;
            lights.sun.color.set(0xf97316);
            lights.sun.position.set(220, 60, -40);
            lights.ambient.intensity = 0.75;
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
            depthTest: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4
        });
        groundMesh = new THREE.Mesh(layoutGeo, layoutMat);
        groundMesh.rotation.x = -Math.PI / 2;
        groundMesh.position.set(0, 0.02, 0);
        groundMesh.renderOrder = 10;
        layoutWorldGroup.add(groundMesh);
        const shadowSurface = new THREE.Mesh(layoutGeo.clone(), new THREE.ShadowMaterial({opacity:.4, depthWrite:false}));
        shadowSurface.rotation.x = -Math.PI/2; shadowSurface.position.y=.04;
        shadowSurface.receiveShadow=true; shadowSurface.renderOrder=11;
        shadowSurface.name = 'LayoutShadowSurface';
        layoutWorldGroup.add(shadowSurface);

        // Load transparent layout cutout
        const layoutB64 = (typeof AVATAR3_LAYOUT_TEXTURE_B64 !== 'undefined') ? AVATAR3_LAYOUT_TEXTURE_B64 : null;
        loadTextureSafe(window.AVATAR3_LAYOUT_SVG_DATA || layoutB64, 'avatar3_satellite_overlay-park1.svg', (tex) => {
            groundMesh.material.map = removeExteriorWhite(tex);
            groundMesh.material.needsUpdate = true;
        });

    }

    /**
     * Build lush 3D trees across parks and boulevard
     */
    function setupDownloadedRoads() {
        if (!THREE.GLTFLoader || !window.AVATAR3_ROADS_B64) return;
        const bytes = Uint8Array.from(atob(window.AVATAR3_ROADS_B64), c => c.charCodeAt(0));
        new THREE.GLTFLoader().parse(bytes.buffer, '', gltf => {
            const roadRoot = gltf.scene;
            const modules = {};
            roadRoot.traverse(obj => {
                if (obj.isMesh && obj.name) modules[obj.name] = obj;
                if (obj.name && ['RoadStraight', 'RoadStraightSolid', 'Road4Way', 'RoadTJunction', 'RoadWide'].includes(obj.name)) {
                    modules[obj.name] = obj;
                }
            });
            const roadsGroup = new THREE.Group();
            roadsGroup.name = 'DownloadedModularRoads';
            layoutWorldGroup.add(roadsGroup);

            const VX = { V0: -73.60, V1: -57.65, V2: -41.95, V3: -25.95, V4: -10.00, V5: 5.90, V6: 23.10, V7: 41.10 };
            const HZ = { H1: -36.25, H2: 18.45 };
            const JUNCTION_SCALE = 0.96;
            const JUNCTION_ARM = 4.3 * JUNCTION_SCALE; // 4.128m flush with 8.6 * 0.96 / 2
            const ROAD_Y = 0.022;

            function instanceModule(modObj, placements, tag) {
                if (!modObj || !placements.length) return;
                modObj.updateMatrixWorld(true);
                const meshes = [];
                modObj.traverse(c => { if (c.isMesh) meshes.push(c); });
                meshes.forEach((srcMesh, idx) => {
                    const mat = srcMesh.material ? srcMesh.material.clone() : new THREE.MeshStandardMaterial({ color: 0x333333 });
                    mat.roughness = Math.max(mat.roughness ?? 0.85, 0.78);
                    mat.metalness = 0.05;
                    mat.polygonOffset = true;
                    mat.polygonOffsetFactor = -3;
                    mat.polygonOffsetUnits = -6;
                    const inst = new THREE.InstancedMesh(srcMesh.geometry, mat, placements.length);
                    inst.name = tag + '-' + idx;
                    inst.castShadow = false;
                    inst.receiveShadow = true;
                    inst.frustumCulled = false;
                    inst.userData = { isRoad: true };
                    const m = new THREE.Matrix4();
                    const q = new THREE.Quaternion();
                    const e = new THREE.Euler();
                    const p = new THREE.Vector3();
                    const s = new THREE.Vector3();
                    placements.forEach((pl, i) => {
                        p.set(pl.x, ROAD_Y, pl.z);
                        e.set(0, pl.yaw || 0, 0);
                        q.setFromEuler(e);
                        s.set(pl.sx || 1, 1, pl.sz || 1);
                        m.compose(p, q, s);
                        inst.setMatrixAt(i, m);
                    });
                    inst.instanceMatrix.needsUpdate = true;
                    roadsGroup.add(inst);
                });
            }

            // 1. 4-Way Intersections
            const fourWays = [
                { x: VX.V1, z: HZ.H1, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE },
                { x: VX.V2, z: HZ.H1, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE },
                { x: VX.V2, z: HZ.H2, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE },
                { x: VX.V3, z: HZ.H2, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE },
                { x: VX.V4, z: HZ.H2, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE },
                { x: VX.V5, z: HZ.H2, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE },
                { x: VX.V6, z: HZ.H2, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE }
            ];
            instanceModule(modules.Road4Way, fourWays, 'Road4Way');

            // 2. 3-Way T-Junctions (bar centerline at local z=0, stem along +Z)
            const tJunctions = [
                { x: VX.V1, z: HZ.H2, yaw: Math.PI / 2, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE },  // bar N-S on V1, stem East H2
                { x: VX.V7, z: HZ.H2, yaw: -Math.PI / 2, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE }, // bar N-S on V7, stem West H2
                { x: VX.V3, z: HZ.H1, yaw: 0, sx: JUNCTION_SCALE, sz: JUNCTION_SCALE }             // bar E-W on H1, stem South V3
            ];
            instanceModule(modules.RoadTJunction, tJunctions, 'RoadTJunction');

            // 3. Tiled Straight Road Corridors (every ~3.2m tile keeps lane stripes & grain proportional)
            const segments = [
                // V0 (Park-4 corridor meeting H1 cleanly without protruding stubs)
                [VX.V0, -58.0, VX.V0, HZ.H1 + 1.0, 3.6],
                // V1
                [VX.V1, -58.0, VX.V1, HZ.H1 - JUNCTION_ARM, 4.4],
                [VX.V1, HZ.H1 + JUNCTION_ARM, VX.V1, HZ.H2 - JUNCTION_ARM, 4.4],
                [VX.V1 + 0.4, HZ.H2 + 2.1, -52.8, 22.8, 3.9],
                // V2
                [VX.V2, -58.0, VX.V2, HZ.H1 - JUNCTION_ARM, 4.4],
                [VX.V2, HZ.H1 + JUNCTION_ARM, VX.V2, HZ.H2 - JUNCTION_ARM, 4.4],
                [VX.V2, HZ.H2 + JUNCTION_ARM, VX.V2, 45.8, 4.4],
                // V3..V7
                [VX.V3, HZ.H1 + JUNCTION_ARM, VX.V3, HZ.H2 - JUNCTION_ARM, 4.4],
                [VX.V3, HZ.H2 + JUNCTION_ARM, VX.V3, 54.4, 4.4],
                [VX.V4, -31.2, VX.V4, HZ.H2 - JUNCTION_ARM, 4.4],
                [VX.V4, HZ.H2 + JUNCTION_ARM, VX.V4, 57.5, 4.4],
                [VX.V5, -31.2, VX.V5, HZ.H2 - JUNCTION_ARM, 4.4],
                [VX.V5, HZ.H2 + JUNCTION_ARM, VX.V5, 55.6, 4.4],
                [VX.V6, -31.2, VX.V6, HZ.H2 - JUNCTION_ARM, 4.4],
                [VX.V6, HZ.H2 + JUNCTION_ARM, VX.V6, 51.0, 4.4],
                [VX.V7, -32.0, VX.V7, HZ.H2 - JUNCTION_ARM, 4.6],
                [VX.V7, HZ.H2 + JUNCTION_ARM, VX.V7, 46.2, 4.6],
                // H1 (NW)
                [-77.0, HZ.H1, VX.V1 - JUNCTION_ARM, HZ.H1, 4.4],
                [VX.V1 + JUNCTION_ARM, HZ.H1, VX.V2 - JUNCTION_ARM, HZ.H1, 4.4],
                [VX.V2 + JUNCTION_ARM, HZ.H1, VX.V3 - JUNCTION_ARM, HZ.H1, 4.4],
                // H2 (Main EW spine)
                [VX.V1 + JUNCTION_ARM, HZ.H2, VX.V2 - JUNCTION_ARM, HZ.H2, 4.4],
                [VX.V2 + JUNCTION_ARM, HZ.H2, VX.V3 - JUNCTION_ARM, HZ.H2, 4.4],
                [VX.V3 + JUNCTION_ARM, HZ.H2, VX.V4 - JUNCTION_ARM, HZ.H2, 4.4],
                [VX.V4 + JUNCTION_ARM, HZ.H2, VX.V5 - JUNCTION_ARM, HZ.H2, 4.4],
                [VX.V5 + JUNCTION_ARM, HZ.H2, VX.V6 - JUNCTION_ARM, HZ.H2, 4.4],
                [VX.V6 + JUNCTION_ARM, HZ.H2, VX.V7 - JUNCTION_ARM, HZ.H2, 4.4],
                // Diagonal East Entrance Avenue (covers full 5.8m black corridor above Plots 1-6)
                [VX.V7 + 0.6, 19.3, 92.0, -6.3, 5.8],
                // Plot 1 / Park-1 stub road (centered cleanly between Plot 1 and Park-1)
                [73.2, 5.4, 76.8, 12.2, 4.2]
            ];
            const tilePlacements = [];
            segments.forEach(([x0, z0, x1, z1, width]) => {
                const dx = x1 - x0, dz = z1 - z0;
                const len = Math.hypot(dx, dz);
                if (len < 0.3) return;
                const yaw = Math.atan2(-dz, dx);
                const tiles = Math.max(1, Math.round(len / 3.2));
                const tileLen = len / tiles;
                const sx = tileLen / 2.0; // RoadStraight base X length is 2.0m
                const sz = width / 4.6;   // RoadStraight base Z width is 4.6m
                for (let t = 0; t < tiles; t++) {
                    const f = (t + 0.5) / tiles;
                    tilePlacements.push({ x: x0 + dx * f, z: z0 + dz * f, yaw, sx, sz });
                }
            });
            instanceModule(modules.RoadStraight, tilePlacements, 'RoadStraight');
            if (renderer) renderer.shadowMap.needsUpdate = true;
        }, error => console.error('Downloaded roads could not load:', error));
    }

    function createGrassTurfTexture() {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#3a7a38';
        ctx.fillRect(0, 0, 256, 256);
        // Subtle natural mowed turf stripes & fine blade texture
        for (let x = 0; x < 256; x += 32) {
            ctx.fillStyle = (x / 32) % 2 === 0 ? 'rgba(68, 138, 62, 0.25)' : 'rgba(42, 95, 40, 0.22)';
            ctx.fillRect(x, 0, 32, 256);
        }
        for (let i = 0; i < 3200; i++) {
            const gx = (i * 73) % 256;
            const gy = (i * 137) % 256;
            ctx.fillStyle = i % 3 === 0 ? '#4e9144' : i % 3 === 1 ? '#2d632b' : '#3d8038';
            ctx.fillRect(gx, gy, 2, 3);
        }
        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(0.18, 0.18);
        if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
        tex.needsUpdate = true;
        return tex;
    }

    function setupParkLawns() {
        const lawnGroup = new THREE.Group();
        lawnGroup.name = 'ParkGreenLawns';
        layoutWorldGroup.add(lawnGroup);

        const grassMat = new THREE.MeshLambertMaterial({
            map: createGrassTurfTexture(),
            fog: false,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -8
        });

        // Cover only the 4 painted park graphics & text labels cleanly while leaving roads/plots untouched
        const parkPolys = [
            // Park-1 (East entrance garden)
            [[76.8, 2.5], [90.8, -3.5], [91.0, 9.8], [80.6, 13.8], [76.8, 7.6]],
            // Park-2 (SW garden)
            [[-60.8, 23.0], [-44.6, 23.0], [-44.6, 46.8], [-49.8, 45.2], [-54.8, 41.2], [-59.5, 34.5]],
            // Park-3 (West playground park)
            [[-77.8, -33.8], [-59.9, -33.8], [-59.9, 15.6], [-64.8, 15.6], [-71.2, -1.5], [-76.2, -20.5]],
            // Park-4 (NW pocket park)
            [[-94.0, -59.2], [-75.3, -59.2], [-75.3, -38.4], [-81.2, -38.4], [-88.2, -49.5]]
        ];

        parkPolys.forEach((pts, idx) => {
            const shape = new THREE.Shape();
            // Shape lies in XY; after rotation.x = -PI/2, world X = X and world Z = -Y
            pts.forEach(([x, z], i) => {
                if (i === 0) shape.moveTo(x, -z);
                else shape.lineTo(x, -z);
            });
            shape.closePath();
            const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), grassMat);
            mesh.name = 'ParkLawn-' + (idx + 1);
            mesh.rotation.x = -Math.PI / 2;
            mesh.position.y = 0.024;
            mesh.receiveShadow = true;
            mesh.castShadow = false;
            lawnGroup.add(mesh);
        });

        // Clean stone paths, circular patios, safety mats & Park-2 water pond inside the parks
        const stoneMat = new THREE.MeshLambertMaterial({ color: 0xd6cfc2, fog: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 });
        const playMat = new THREE.MeshLambertMaterial({ color: 0xc26d47, fog: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 });
        const pondRimMat = new THREE.MeshLambertMaterial({ color: 0x94a3b8, fog: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 });
        const pondWaterMat = new THREE.MeshLambertMaterial({ color: 0x0ea5e9, fog: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });

        function addFlatDisc(mat, x, z, radius, y = 0.032) {
            const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 24), mat);
            const propM = metricPropMatrix(new THREE.Vector3(x, y, z), 0, 1);
            m.matrixAutoUpdate = false;
            m.matrix.copy(propM.multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)));
            m.receiveShadow = true;
            lawnGroup.add(m);
        }

        function addPathStrip(x0, z0, x1, z1, width = 1.1) {
            const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
            const geo = new THREE.PlaneGeometry(len, width);
            const m = new THREE.Mesh(geo, stoneMat);
            m.position.set((x0 + x1) / 2, 0.030, (z0 + z1) / 2);
            m.rotation.set(-Math.PI / 2, 0, Math.atan2(-dz, dx), 'YXZ');
            m.receiveShadow = true;
            lawnGroup.add(m);
        }

        // Park-3 east stone promenade & rubber safety mats under playground stations
        addPathStrip(-62.2, -31.5, -62.2, 12.5, 1.35);
        addFlatDisc(playMat, -69.0, -25.8, 2.35);
        addFlatDisc(playMat, -66.8, -16.2, 2.60);
        addFlatDisc(playMat, -67.8, -7.8, 2.45);
        addFlatDisc(playMat, -65.8, 2.0, 2.00);

        // Park-2 circular patio plaza under gazebo, garden path & natural pond
        addFlatDisc(stoneMat, -54.2, 29.8, 2.25);
        addFlatDisc(playMat, -49.2, 26.8, 1.80);
        addFlatDisc(pondRimMat, -53.2, 38.2, 3.00, 0.029);
        addFlatDisc(pondWaterMat, -53.2, 38.2, 2.60, 0.033);

        // Park-1 central gazebo patio & walkway
        addFlatDisc(stoneMat, 84.2, 6.2, 2.25);

        // Park-4 playground mats & east bench strip
        addFlatDisc(playMat, -83.4, -52.5, 2.10);
        addFlatDisc(playMat, -80.2, -44.8, 1.85);
    }

    function addParkPlayEquipment(parent) {
        const playGroup = new THREE.Group();
        playGroup.name = 'ParkPlayEquipment';
        parent.add(playGroup);

        const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.5 });
        const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
        const yellowMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45 });
        const blueMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.35 });
        const woodMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 });
        const sandMat = new THREE.MeshStandardMaterial({ color: 0xe7d294, roughness: 0.95 });
        const roofMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.72 });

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
            mountEquip(g, x, z, yaw, 0.95);
        }

        function addSeesaw(x, z, yaw, scale = 0.9) {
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
            const rim = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.18, 1.55), woodMat);
            rim.position.y = 0.09;
            g.add(rim);
            const sand = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.14, 1.28), sandMat);
            sand.position.y = 0.12;
            g.add(sand);
            mountEquip(g, x, z, yaw, 0.95);
        }

        function addMerryGoRound(x, z) {
            const g = new THREE.Group();
            const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 1.0, 0.10, 20), yellowMat);
            disc.position.y = 0.12;
            g.add(disc);
            addSegment(g, 0, 0.12, 0, 0, 0.78, 0, 0.08, poleMat);
            for (let i = 0; i < 4; i++) {
                const a = (i * Math.PI) / 2;
                const rx = Math.cos(a) * 0.80, rz = Math.sin(a) * 0.80;
                addSegment(g, rx, 0.16, rz, rx, 0.68, rz, 0.028, blueMat);
                addSegment(g, rx, 0.68, rz, 0, 0.68, 0, 0.028, redMat);
            }
            mountEquip(g, x, z, 0, 0.95);
        }

        function addParkGazebo(x, z, yaw) {
            const g = new THREE.Group();
            const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.62, 0.10, 6), woodMat);
            pad.position.y = 0.05;
            g.add(pad);
            for (let i = 0; i < 6; i++) {
                const a = (i * Math.PI) / 3;
                addSegment(g, Math.cos(a) * 1.32, 0.08, Math.sin(a) * 1.32, Math.cos(a) * 1.32, 2.05, Math.sin(a) * 1.32, 0.055, poleMat);
            }
            const roof = new THREE.Mesh(new THREE.ConeGeometry(1.88, 0.82, 6), roofMat);
            roof.position.y = 2.45;
            g.add(roof);
            mountEquip(g, x, z, yaw, 0.92);
        }

        // Park-3 Main Playground
        addSwingSet(-69.0, -25.8, 0.22, 0.92);
        addSlideTower(-66.8, -16.2, Math.PI / 2);
        addSandbox(-70.2, -9.2, 0.20);
        addSeesaw(-66.2, -7.2, 0.15, 0.92);
        addMerryGoRound(-65.8, 2.0);

        // Park-2 Pond Garden & Gazebo
        addSeesaw(-49.2, 26.8, -0.35, 0.85);
        addParkGazebo(-54.2, 29.8, 0.40);

        // Park-1 Welcome Gazebo
        addParkGazebo(84.2, 6.2, -0.45);

        // Park-4 NW Pocket Playground
        addSwingSet(-83.4, -52.5, 0.55, 0.80);
        addSeesaw(-80.2, -44.8, 0.55, 0.82);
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

            // Sample perimeter border chains by uniform arc-length, skipping the East Entrance gate
            const northEastBorder = [[.119,.071],[.368,.082],[.372,.229],[.665,.265],[.681,.601],[.868,.425]];
            const southWestBorder = [[.876,.535],[.861,.606],[.686,.754],[.644,.891],[.513,.945],[.341,.902],[.294,.824],[.253,.704],[.215,.510],[.187,.268],[.119,.071]];
            const sampleChainEvenly = (chain, spacing = 4.4) => {
                let carry = 0;
                for (let i = 1; i < chain.length; i++) {
                    const a = new THREE.Vector3((chain[i-1][0]-.5)*LAYOUT_WIDTH, 0, (chain[i-1][1]-.5)*LAYOUT_HEIGHT);
                    const b = new THREE.Vector3((chain[i][0]-.5)*LAYOUT_WIDTH, 0, (chain[i][1]-.5)*LAYOUT_HEIGHT);
                    const segLen = a.distanceTo(b);
                    let d = carry;
                    while (d <= segLen + 1e-4) {
                        const position = a.clone().lerp(b, d / segLen);
                        const nearPlot = Object.values(plotGroups).some(plot => plot.position.distanceTo(position) < 3.2);
                        const nearGate = position.x > 85 && position.z > -8 && position.z < 1.5;
                        if (!nearPlot && !nearGate) {
                            placements.push({
                                position,
                                height: 3.4 + (placements.length % 3) * 0.30,
                                yaw: (placements.length * 1.618) % (Math.PI * 2)
                            });
                        }
                        d += spacing;
                    }
                    carry = d - segLen;
                }
            };
            sampleChainEvenly(northEastBorder, 4.4);
            sampleChainEvenly(southWestBorder, 4.4);

            // Balanced Park Trees & Walkway Benches framing all 4 green parks cleanly
            const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;
            const parks = [
                {
                    name: 'Park-1',
                    trees: [[79.4, 11.4], [89.2, 7.6], [89.2, 1.4], [79.8, 3.6]],
                    benches: [[80.6, 6.6, -0.45], [87.8, 4.0, -0.45], [84.4, 9.2, 2.69]]
                },
                {
                    name: 'Park-2',
                    trees: [[-58.8, 25.0], [-47.0, 24.6], [-58.0, 32.0], [-47.0, 44.0], [-51.0, 43.2]],
                    benches: [[-56.8, 30.8, 0.70], [-50.0, 32.8, -2.35], [-48.5, 39.2, -2.35]]
                },
                {
                    name: 'Park-3',
                    trees: [[-75.2, -31.2], [-64.0, -31.5], [-73.5, -21.0], [-72.2, -13.5], [-68.8, -1.5], [-64.2, 11.5]],
                    benches: [[-62.2, -24.5, Math.PI / 2], [-62.2, -14.5, Math.PI / 2], [-62.2, -4.5, Math.PI / 2], [-62.2, 5.5, Math.PI / 2]]
                },
                {
                    name: 'Park-4',
                    trees: [[-90.0, -56.5], [-85.5, -56.8], [-80.5, -56.8], [-85.0, -45.0]],
                    benches: [[-77.6, -53.0, -Math.PI / 2], [-77.6, -48.5, -Math.PI / 2]]
                }
            ];
            parks.forEach(park => park.trees.forEach(([x, z], index) => placements.push({
                position: new THREE.Vector3(x, 0.04, z),
                height: 3.9 + (index % 3) * 0.35,
                yaw: index * 1.9
            })));

            trees.traverse(obj => {
                if (!obj.isMesh || !obj.material) return;
                obj.material.fog = false;
                if (obj.material.map) {
                    obj.material.map.anisotropy = Math.min(8, maxAniso);
                    obj.material.map.needsUpdate = true;
                }
                if (String(obj.material.name || '').toLowerCase().includes('leav')) {
                    obj.material.alphaTest = 0.26;
                    obj.material.side = THREE.DoubleSide;
                }
            });
            instanceLandscapeModel(trees, placements, landscaping, 'BorderAndParkTrees');

            const benchPlacements = parks.flatMap(park => park.benches.map(([x, z, yaw]) => ({
                position: new THREE.Vector3(x, 0.04, z), yaw, width: 1.85, park: park.name
            })));
            bench.traverse(obj => { if (obj.isMesh && obj.material) obj.material.fog = false; });
            instanceLandscapeModel(bench, benchPlacements, landscaping, 'ParkBenches');

            addParkPlayEquipment(landscaping);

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
            const houseMesh = createPlotArchitectureMesh(plotNo, detail, status, colorHex, pWidth, pDepth, style, plotGroup);
            houseMesh.name = 'House-' + plotNo;
            plotGroup.name = 'Villa-' + plotNo;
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

            layoutWorldGroup.add(plotGroup);
            plotGroups[plotNo] = plotGroup;
        });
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

    function createPlotArchitectureMesh(plotNo, detail, status, colorHex, pWidth, pDepth, styleKey, plotGroup) {
        const style = styleKey || customPlotStyles[plotNo] || globalDefaultStyle || 'villa';
        if (style === 'downloaded' && downloadedHouseTemplate) {
            const wrapper = new THREE.Group();
            const house = new THREE.LOD();
            house.autoUpdate = false;
            if (downloadedHouseFullTemplate) house.addLevel(downloadedHouseFullTemplate.clone(true), 0);
            house.addLevel(downloadedHouseTemplate.clone(true), downloadedHouseFullTemplate ? 160 : 0);
            if (downloadedHouseFarTemplate) house.addLevel(downloadedHouseFarTemplate.clone(true), 600);
            houseLods.set(String(plotNo), house);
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
            const houseScaleY = (scaleX + scaleZ) * 0.62;
            house.scale.set(scaleX, houseScaleY, scaleZ);
            house.rotation.y = yaw;
            house.traverse(object => {
                if (!object.isMesh) return;
                object.material = object.material.clone();
                // Only far LOD uses planar faces; optimized & full luxury villas keep crisp smooth shading.
                object.material.flatShading = object.userData.farHouse === true;
                object.material.fog = false;
                object.castShadow = true;
                object.receiveShadow = true;
                object.userData.sharedHouseGeometry = true;
            });
            wrapper.add(house);
            const pickHeight = downloadedHouseSize.y * houseScaleY;
            const pickProxy = new THREE.Mesh(
                new THREE.BoxGeometry(fitX, pickHeight, fitZ),
                new THREE.MeshBasicMaterial({visible:false})
            );
            pickProxy.rotation.y = yaw;
            pickProxy.position.y = pickHeight / 2;
            wrapper.add(pickProxy);
            wrapper.position.y = .045;
            wrapper.userData = {plotNo, detail, status, baseColorHex:colorHex,
                baseColor:new THREE.Color(colorHex), defaultY:.045, pWidth, pDepth,
                pHeight:pickHeight + .045, parentGroup:plotGroup, styleKey:'downloaded'};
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
                // Alternate plots in spatial road-side order, rather than plot-number order.
                const rows = new Map();
                Object.entries(plotGroups).forEach(([plotNo, group]) => {
                    const yaw = roadFacingYaw(group, getPlotDetails(plotNo));
                    const direction = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
                    const alongX = Math.abs(direction.x) > Math.abs(direction.z);
                    const side = alongX ? Math.sign(direction.x) : Math.sign(direction.z);
                    const rowKey = `${alongX ? 'x' : 'z'}:${side}:${Math.round((alongX ? group.position.x : group.position.z) / 3)}`;
                    if (!rows.has(rowKey)) rows.set(rowKey, []);
                    rows.get(rowKey).push({plotNo, group, yaw, direction, order:alongX ? group.position.z : group.position.x});
                });
                rows.forEach(row => {
                    row.sort((a, b) => a.order - b.order || Number(a.plotNo) - Number(b.plotNo));
                    row.forEach((item, index) => {
                        if (index % 2) return;
                        const data = plotMeshes[item.plotNo].userData;
                        const edge = (Math.abs(item.direction.x) * data.pWidth + Math.abs(item.direction.z) * data.pDepth) / 2;
                        const position = item.group.position.clone().addScaledVector(item.direction, edge + .28);
                        position.y = .12;
                        streetLightPlacements.push({plotNo:item.plotNo, position, yaw:item.yaw});
                    });
                });
                streetLightGroup = new THREE.Group();
                streetLightGroup.name = 'DownloadedStreetLights';
                layoutWorldGroup.add(streetLightGroup);
                [near, far].forEach((model, level) => {
                    const bounds = new THREE.Box3().setFromObject(model);
                    const center = bounds.getCenter(new THREE.Vector3());
                    const scale = 2.1 / bounds.getSize(new THREE.Vector3()).y;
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
        if (!force && now - lastStreetLightUpdate < 250) return;
        lastStreetLightUpdate = now;
        layoutWorldGroup.updateMatrixWorld(true);
        const ranked = streetLightPlacements.map(item => ({...item,
            distance:item.position.clone().applyMatrix4(layoutWorldGroup.matrixWorld).distanceTo(camera.position)}))
            .sort((a, b) => a.distance - b.distance);
        const nearby = new Set(ranked.filter(item => item.distance < 90).slice(0, 8).map(item => item.plotNo));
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
        const installCar = () => {
            const bytes = Uint8Array.from(atob(window.AVATAR3_CAR_B64), c => c.charCodeAt(0));
            new THREE.GLTFLoader().parse(bytes.buffer, '', gltf => {
                const car = gltf.scene;
                const bounds = new THREE.Box3().setFromObject(car);
                const size = bounds.getSize(new THREE.Vector3());
                const center = bounds.getCenter(new THREE.Vector3());
                const dimensions = new THREE.Group();
                dimensions.scale.set(2.05 / size.x, 1.35 / size.y, 4.7 / size.z);
                car.position.set(-center.x, -bounds.min.y, -center.z);
                dimensions.add(car); heading.add(dimensions);
                car.traverse(object => {
                    if (!object.isMesh) return;
                    object.castShadow = false; object.receiveShadow = true;
                    const materials = Array.isArray(object.material) ? object.material : [object.material];
                    materials.forEach(material => {
                        const name = String(material.name || '').toLowerCase();
                        if (name.includes('glass')) { material.transmission = 0; material.transparent = true; material.opacity = .45; material.depthWrite = false; }
                        if (name.includes('headlight')) headlightMat = material;
                        if (name.includes('brakelight')) taillightMat = material;
                    });
                });
                group.updateMatrixWorld(true);
                const carAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(car.getWorldQuaternion(new THREE.Quaternion()));
                car.traverse(object => {
                    if (!/^Wheel(Front|Rear)[LR]$/.test(object.name)) return;
                    object.userData.spinAxis = carAxis.clone().applyQuaternion(object.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
                    group.userData.wheels.push(object);
                });
                group.userData.modelLoaded = true;
                group.userData.worldDimensions = { length:4.7, width:2.05, height:1.35 };
                applyLightingMode(currentLightingMode);
            }, error => console.error('Detailed car could not load:', error));
        };
        if (window.AVATAR3_CAR_B64) installCar();
        else {
            const script = document.createElement('script');
            script.src = 'downloaded_car_data.js'; script.onload = installCar;
            script.onerror = () => console.error('Detailed car asset could not load. Keep downloaded_car_data.js beside the HTML.');
            document.body.appendChild(script);
        }

        // Follow the paved lane between the 176/167 and 157/166 plot rows.
        const laneX = (828 / 2500 - 0.5) * LAYOUT_WIDTH;
        const wholeLayoutWaypoints = [450, 932].map(top => ({
            x: laneX,
            z: (top / 1579 - 0.5) * LAYOUT_HEIGHT
        }));

        singleCarMesh = group;
        singleCarMesh.position.set(wholeLayoutWaypoints[0].x, .06 / calibration.scale, wholeLayoutWaypoints[0].z);
        layoutWorldGroup.add(singleCarMesh);

        singleCarState = {
            mesh: singleCarMesh,
            waypoints: wholeLayoutWaypoints,
            targetIndex: 1,
            speed: 5.5, // metres per second (19.8 km/h), independent of layout scale
            currentYaw: 0
        };

        console.log('Detailed licensed car follows the layout road route at 19.8 km/h.');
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

            // Beacon pulsing
            if (beaconRing && beaconRing.visible) {
                const s = window.matchMedia('(prefers-reduced-motion: reduce)').matches?1:1 + Math.sin(performance.now() * 0.003) * 0.15;
                beaconRing.scale.set(s, s, 1);
            }

            if (controls) controls.update();
            constrainCameraAboveGround();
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
    function updateHouseDetailLevels() {
        if (!camera || !scene || !houseLods.size) return;
        scene.updateMatrixWorld();
        const nearby = [];
        houseLods.forEach((lod, plotNo) => {
            if (!plotGroups[plotNo]?.visible) return;
            lod.getWorldPosition(houseWorldPosition);
            nearby.push({lod, distance:camera.position.distanceTo(houseWorldPosition), plotNo});
        });
        nearby.sort((a,b) => a.distance-b.distance);
        if (nearby[0]?.distance < 85 && !downloadedHouseFullTemplate) loadFullHouseOnDemand();
        let fullCount = 0, mediumCount = 0;
        nearby.forEach(({lod,distance,plotNo}) => {
            let level = lod.levels.length-1;
            if (downloadedHouseFullTemplate && distance < 85 && fullCount < 2) {
                level = 0; fullCount++;
            } else if (distance < 420 && mediumCount < 48) {
                level = downloadedHouseFullTemplate ? 1 : 0; mediumCount++;
            }
            lod.levels.forEach((entry,index) => entry.object.visible = index === level);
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
        container.addEventListener('pointerdown',e=>{
            if(e.pointerType==='mouse' || e.target!==renderer.domElement) return;
            activeTouches.add(e.pointerId);
            if(activeTouches.size!==1) {touchStart=null;return;}
            touchStart={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
        });
        container.addEventListener('pointermove',e=>{
            if(touchStart?.id===e.pointerId && Math.hypot(e.clientX-touchStart.x,e.clientY-touchStart.y)>10) touchStart.moved=true;
        });
        container.addEventListener('pointerup',e=>{
            if(e.pointerType==='mouse') return;
            const tap=touchStart?.id===e.pointerId && !touchStart.moved && activeTouches.size===1;
            activeTouches.delete(e.pointerId);touchStart=null;
            lastTouchTap=Date.now();
            if(!tap) return;
            const plotNo=pickTouchPlot(e);
            if(plotNo) selectPlot(plotNo,true);
        });
        container.addEventListener('pointercancel',e=>{activeTouches.delete(e.pointerId);touchStart=null;lastTouchTap=Date.now();});

        container.addEventListener('mousemove', (e) => {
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
            if (far) {
                const farBounds = new THREE.Box3().setFromObject(far);
                const farCenter = farBounds.getCenter(new THREE.Vector3());
                far.position.set(-farCenter.x, -farBounds.min.y, -farCenter.z);
                far.traverse(object => { if (object.isMesh) { object.userData.distantHouse = true; object.userData.farHouse = true; } });
                downloadedHouseFarTemplate = new THREE.Group();
                downloadedHouseFarTemplate.add(far);
            }
            if (full) {
                const fullBounds = new THREE.Box3().setFromObject(full);
                const fullCenter = fullBounds.getCenter(new THREE.Vector3());
                downloadedHouseSize = fullBounds.getSize(new THREE.Vector3());
                full.position.set(-fullCenter.x, -fullBounds.min.y, -fullCenter.z);
                downloadedHouseFullTemplate = new THREE.Group();
                downloadedHouseFullTemplate.add(full);
            }
            globalDefaultStyle = 'downloaded';
            Object.keys(plotMeshes).forEach(plotNo => {
                customPlotStyles[plotNo] = 'downloaded';
                rebuildPlotModel(plotNo, 'downloaded', false, false);
            });
            try { localStorage.setItem('avatar3_house_styles_v1', JSON.stringify(customPlotStyles)); } catch (_) {}
            if (selectedPlotNo) {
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
        const oldMesh = plotMeshes[plotNo];
        const group = plotGroups[plotNo];
        if (!oldMesh || !group) return;

        customPlotStyles[plotNo] = styleKey;
        if (persist) { try { localStorage.setItem('avatar3_house_styles_v1', JSON.stringify(customPlotStyles)); } catch (_) {} }
        houseLods.delete(String(plotNo));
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
            rebuildPlotModel(plotNo, styleKey);
        });
        console.log(`✅ Applied architectural house style '${styleKey}' to all 206 plots.`);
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
        carPosition: singleCarMesh ? singleCarMesh.position.toArray() : null,
        cameraPosition: camera ? camera.position.toArray() : null
    });

    function setupSatelliteBackdrop() {
        // A single baked aerial surface prevents depth fighting and transparent sorting flicker.
        const aerial = window.AVATAR3_WIDE_AERIAL;
        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(aerial ? aerial.width : 1400, aerial ? aerial.depth : 933),
            new THREE.MeshBasicMaterial({
                color:0xffffff, side:THREE.DoubleSide,
                transparent:false, depthWrite:true, fog:false,
                polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1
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
