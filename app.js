// Official Sales WhatsApp Lead Notification Number
const COMPANY_SALES_WHATSAPP = '919100091540';

// State management
let plotData = [];
let activeFilters = {
    facing: null,
    status: null
};

// Layout management pools
let currentProject = document.body.dataset.project || 'avatar1';
let avatarDataPool = {
    avatar1: [],
    avatar2: [],
    avatar3: []
};
let avatarCoordsPool = {
    avatar1: {},
    avatar2: {},
    avatar3: {}
};

// Leaflet GIS Map state
let leafletMap = null;
let isSatelliteActive = false;
let is3DViewActive = false;
let leafletMarkers = {};
let activeSearchPlot = null;
let selectedVisitPlot = null;
let miniMap = null;
let miniMapRect = null;
let simulatedLocks = {};

const projectMetadata = {
    avatar1: {
        title: "Aspirealty Avatar - Phase 1",
        location: "Kadthal, Srisailam Highway, Hyderabad",
        area: "24.49 Acres",
        plots: "328 Plots",
        lpNumber: "TLP No. 224/2023/H (DTCP Approved)",
        status: "Completed & Ready for Construction",
        highlights: [
            "Located in FCDA / Future City zone",
            "RERA Registered project: P02400007808",
            "Mega 70-acre proposed gated community layout",
            "Immediate spot registration & development",
            "Underground drainage, water lines & electricity ready"
        ]
    },
    avatar2: {
        title: "Aspirealty Avatar 2",
        location: "Karkalpahad, Srisailam Highway, Hyderabad",
        area: "17 Acres (1st phase)",
        plots: "96 Plots",
        lpNumber: "RERA Reg: P02400009896 (DTCP Approved)",
        status: "Infrastructure Construction Stage",
        highlights: [
            "Strategic position in FCDA / Future City Development zone",
            "550 meters from the Srisailam Highway",
            "Connected to the 300-ft Tata Greenfield Road",
            "Lush green avenue plantations and overhead water storage",
            "Positioned within the Regional Ring Road (RRR) corridor"
        ]
    },
    avatar3: {
        title: "Aspirealty Avatar 3",
        location: "Karkalapahad, Srisailam Highway, Hyderabad",
        area: "13 Acres",
        plots: "206 Plots",
        lpNumber: "DTCP Approved",
        status: "Active & 3D Interactive Model Live",
        highlights: [
            "Aspirealty Avatar 3 - Premium Gated Community Plots",
            "Interactive Real-Time 3D Digital Model with Villa/Duplex styles",
            "206 DTCP Approved plots with instant spot registration",
            "Strategic location in FCDA / Future City corridor",
            "Connected to the 300-ft Greenfield highway & Srisailam Highway"
        ]
    }
};

const siteBounds = {
    west: 78.53563,
    south: 16.92999,
    east: 78.54038,
    north: 16.93272
};

// Map Pan/Zoom state
let zoomScale = 1.0;
let minPresetZoomScale = 1.0;
let panX = 0;
let panY = 0;
let isDragging = false;
let startX = 0;
let startY = 0;

// Coordinate Mapper State
let isMapperMode = false;
let activeMapperPlot = 1;
let mouseDownPos = { x: 0, y: 0 };

// DOM Cache
const mapViewport = document.getElementById('mapViewport');
const mapContainer = document.getElementById('mapContainer');
const mapImage = document.getElementById('mapImage');
const plotsOverlay = document.getElementById('plotsOverlay');
const searchInput = document.getElementById('searchInput');
const searchClearBtn = document.getElementById('searchClearBtn');
const searchSuggestions = document.getElementById('searchSuggestions');
const facingFilterGrid = document.getElementById('facingFilterGrid');
const statusLegendList = document.getElementById('statusLegendList');
const plotModal = document.getElementById('plotModal');
const modalBackdrop = document.getElementById('modalBackdrop');
const modalBody = document.getElementById('modalBody');
const modalCloseBtn = document.getElementById('modalCloseBtn');
const mapTip = document.getElementById('mapTip');

// Sidebar toggle for mobile
const sidebar = document.getElementById('sidebar');
const sidebarToggleBtn = document.getElementById('sidebarToggleBtn');
const sidebarCloseBtn = document.getElementById('sidebarCloseBtn');

// Stats DOM
const statTotalPlots = document.getElementById('statTotalPlots');
const statAvailablePlots = document.getElementById('statAvailablePlots');
const statBookedPlots = document.getElementById('statBookedPlots');
const statMortgagePlots = document.getElementById('statMortgagePlots');

// Mapper DOM
const mapperSection = document.getElementById('mapperSection');
const toggleMapperBtn = document.getElementById('toggleMapperBtn');
const mapperPanel = document.getElementById('mapperPanel');
const mapperActivePlot = document.getElementById('mapperActivePlot');
const mapperPlotList = document.getElementById('mapperPlotList');
const mapperExportBtn = document.getElementById('mapperExportBtn');

// Initial Load Setup
window.addEventListener('DOMContentLoaded', () => {
    // Parse URL parameters BEFORE initApp so the correct project loads
    const urlParams = new URLSearchParams(window.location.search);
    const targetProj = document.body.dataset.project || urlParams.get('project');
    const isCustomerShare = urlParams.get('share') === 'true';

    // Set project before initialization if a share/project param exists
    if (targetProj && (targetProj === 'avatar1' || targetProj === 'avatar2' || targetProj === 'avatar3')) {
        currentProject = targetProj;
    }

    initApp();
    setupMapControls();
    setupSearch();
    setupFilters();
    setupMobileSidebar();
    setupMapper();
    setupAdmin();
    setupSatelliteToggle();
    setupProjectNavigation();
    setupInterestModal();

    // Legacy query links navigate to the dedicated project page
    if (!document.body.dataset.project && targetProj && (targetProj === 'avatar1' || targetProj === 'avatar2' || targetProj === 'avatar3')) {
        // Use a small delay to allow data to finish loading, then click the correct tab
        setTimeout(() => {
            const btn = document.querySelector(`.project-nav-btn[data-project="${targetProj}"]`);
            if (btn) {
                btn.click();
            }
        }, 800);
    }

    // Customer Shared View Isolation
    if (isCustomerShare && targetProj) {
        const projNavSection = document.getElementById('projectNavSection');
        if (projNavSection) projNavSection.style.display = 'none';

        // Hide Staff Login for customer views
        const sidebarFooterEl = document.getElementById('sidebarFooter');
        if (sidebarFooterEl) sidebarFooterEl.style.display = 'none';

        const projTitle = targetProj === 'avatar1' ? 'Avatar 1' : (targetProj === 'avatar2' ? 'Avatar 2' : 'Avatar 3');
        let customerBanner = document.getElementById('customerShareNotice');
        if (!customerBanner) {
            customerBanner = document.createElement('div');
            customerBanner.id = 'customerShareNotice';
            customerBanner.style.cssText = 'background: linear-gradient(90deg, #0f172a, #1e293b); color: #60a5fa; text-align: center; padding: 10px 16px; font-size: 14px; font-weight: 800; display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; position: relative; z-index: 999; border-bottom: 2px solid #3b82f6; letter-spacing: 0.5px;';
            customerBanner.innerHTML = `<i class="fa-solid fa-gem"></i> Aspirealty ${projTitle} — Interactive Digital Layout`;
            document.body.insertBefore(customerBanner, document.body.firstChild);
        }
    }
});

// Main App Initialization
function initApp() {
    // Populate Avatar 3 coordinates from global variable loaded by avatar3_plot_coords.js or plot_coords.js
    if (typeof plotCoordinatesAvatar3 !== 'undefined' && Object.keys(plotCoordinatesAvatar3).length) {
        avatarCoordsPool.avatar3 = plotCoordinatesAvatar3;
    } else if (typeof plotCoordinates !== 'undefined') {
        avatarCoordsPool.avatar3 = plotCoordinates;
    }

    // Populate Avatar 2 coordinates from global variable loaded by avatar2_plot_coords.js
    if (typeof plotCoordinatesAvatar2 !== 'undefined') {
        avatarCoordsPool.avatar2 = plotCoordinatesAvatar2;
    }

    // Populate Avatar 1 coordinates from global variable loaded by avatar1_plot_coords.js
    if (typeof plotCoordinatesAvatar1 !== 'undefined') {
        avatarCoordsPool.avatar1 = plotCoordinatesAvatar1;
    }

    // Load Avatar 3 data from local storage if exists
    const localDataAvatar3 = localStorage.getItem('aspire_avatar3_data');
    if (localDataAvatar3) {
        try {
            avatarDataPool.avatar3 = JSON.parse(localDataAvatar3).filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
        } catch (e) {
            console.error('Error parsing local storage Avatar 3 data', e);
        }
    }
    
    // Load Avatar 2 data from local storage if exists
    const localDataAvatar2 = localStorage.getItem('aspire_avatar2_data');
    if (localDataAvatar2) {
        try {
            avatarDataPool.avatar2 = JSON.parse(localDataAvatar2).filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
        } catch (e) {
            console.error('Error parsing local storage Avatar 2 data', e);
        }
    }

    // Load Avatar 1 data from local storage if exists
    const localDataAvatar1 = localStorage.getItem('aspire_avatar1_data');
    if (localDataAvatar1) {
        try {
            avatarDataPool.avatar1 = JSON.parse(localDataAvatar1).filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
        } catch (e) {
            console.error('Error parsing local storage Avatar 1 data', e);
        }
    }

    // Fetch Avatar 3 JSON or use offline dataset
    let fetch3 = Promise.resolve();
    if (typeof plotDataRawAvatar3 !== 'undefined' && plotDataRawAvatar3.length) {
        avatarDataPool.avatar3 = plotDataRawAvatar3.filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
    } else {
        fetch3 = fetch('avatar3_data.json')
            .then(response => {
                if (!response.ok) throw new Error('Data fetch failed');
                return response.json();
            })
            .then(data => {
                if (!avatarDataPool.avatar3.length) {
                    avatarDataPool.avatar3 = data.filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
                }
            })
            .catch(err => {
                console.warn('CORS or network error. Falling back to offline dataset (data.js) for Avatar 3:', err);
                if (typeof plotDataRaw !== 'undefined' && !avatarDataPool.avatar3.length) {
                    avatarDataPool.avatar3 = plotDataRaw.filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
                }
            });
    }

    // Fetch Avatar 2 JSON
    const fetch2 = fetch('avatar2_digi/data.json')
        .then(response => {
            if (!response.ok) throw new Error('Data fetch failed');
            return response.json();
        })
        .then(data => {
            const freshData = data.filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
            if (!avatarDataPool.avatar2.length) {
                avatarDataPool.avatar2 = freshData;
            } else {
                freshData.forEach(item => {
                    let existing = avatarDataPool.avatar2.find(p => String(p.plot_no) === String(item.plot_no));
                    if (existing) {
                        if (item.customer_name) existing.customer_name = item.customer_name;
                        if (item.plot_status) existing.plot_status = item.plot_status;
                    } else {
                        avatarDataPool.avatar2.push(item);
                    }
                });
            }
        })
        .catch(err => {
            console.warn('CORS or network error. Falling back to offline dataset (avatar2_data.js) for Avatar 2:', err);
            if (typeof plotDataRawAvatar2 !== 'undefined') {
                const fallbackData = plotDataRawAvatar2.filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
                if (!avatarDataPool.avatar2.length) {
                    avatarDataPool.avatar2 = fallbackData;
                } else {
                    fallbackData.forEach(item => {
                        let existing = avatarDataPool.avatar2.find(p => String(p.plot_no) === String(item.plot_no));
                        if (existing && item.customer_name) existing.customer_name = item.customer_name;
                    });
                }
            }
        });

    // Fetch Avatar 1 JSON
    const fetch1 = fetch('avatar1_data.json')
        .then(response => {
            if (!response.ok) throw new Error('Data fetch failed');
            return response.json();
        })
        .then(data => {
            const freshData = data.filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
            if (!avatarDataPool.avatar1.length) {
                avatarDataPool.avatar1 = freshData;
            } else {
                freshData.forEach(item => {
                    let existing = avatarDataPool.avatar1.find(p => String(p.plot_no) === String(item.plot_no));
                    if (existing) {
                        if (item.customer_name) existing.customer_name = item.customer_name;
                        if (item.plot_status) existing.plot_status = item.plot_status;
                    } else {
                        avatarDataPool.avatar1.push(item);
                    }
                });
            }
        })
        .catch(err => {
            console.warn('CORS or network error. Falling back to offline dataset (avatar1_data.js) for Avatar 1:', err);
            if (typeof plotDataRawAvatar1 !== 'undefined') {
                const fallbackData = plotDataRawAvatar1.filter(item => !isNaN(Number(item.plot_no)) && Number(item.plot_no) > 0);
                if (!avatarDataPool.avatar1.length) {
                    avatarDataPool.avatar1 = fallbackData;
                } else {
                    fallbackData.forEach(item => {
                        let existing = avatarDataPool.avatar1.find(p => String(p.plot_no) === String(item.plot_no));
                        if (existing && item.customer_name) existing.customer_name = item.customer_name;
                    });
                }
            }
        });

    // Fallback coordinates fetch in case script load failed but json works
    let fetchCoordsPromise = Promise.resolve();
    if (!avatarCoordsPool.avatar2 || !Object.keys(avatarCoordsPool.avatar2).length) {
        fetchCoordsPromise = fetch('avatar2_plot_coords.json')
            .then(res => res.json())
            .then(coords => {
                avatarCoordsPool.avatar2 = coords;
            })
            .catch(err => console.error('Failed to load Avatar 2 coordinates from JSON fallback:', err));
    }

    let fetchCoordsPromise1 = Promise.resolve();
    if (!avatarCoordsPool.avatar1 || !Object.keys(avatarCoordsPool.avatar1).length) {
        fetchCoordsPromise1 = fetch('avatar1_plot_coords.json')
            .then(res => res.json())
            .then(coords => {
                avatarCoordsPool.avatar1 = coords;
            })
            .catch(err => console.error('Failed to load Avatar 1 coordinates from JSON fallback:', err));
    }

    Promise.all([fetchCoordsPromise, fetchCoordsPromise1, fetch3, fetch2, fetch1]).finally(() => {
        // Set the active project plotData reference
        plotData = avatarDataPool[currentProject] || [];
        
        updateSidebarAndHeaderForProject(currentProject);

        const layout = {
            avatar1: { image: 'avatar1_map_layout.jpg', height: '647px' },
            avatar2: { image: 'avatar2_digi/map_layout.jpg', height: '646px' },
            avatar3: { image: 'avatar3_schematic_layout.jpg?v=2', height: '576px' }
        }[currentProject];
        mapContainer.style.width = mapImage.style.width = '1024px';
        mapContainer.style.height = mapImage.style.height = layout.height;
        mapImage.src = layout.image;
        
        // Render dots, stats and fit using fallback data
        renderPlotDots();
        updateStatistics();
        setTimeout(fitMapToViewport, 100);
        setupAdminState();
    });
}

// ----------------------------------------------------
// Rendering Plots & Data Setup
// ----------------------------------------------------

function getStatusColor(status) {
    const s = String(status).toUpperCase().trim();
    if (s === 'AVAILABLE') return 'var(--status-available)';
    if (s === 'SOLD' || s === 'BOOKED') return 'var(--status-sold)';
    if (s === 'HOLD') return 'var(--status-hold)';
    if (s === 'MORTGAGE' || s === 'MORTAGAGE') return 'var(--status-mortgage)';
    if (s === 'REGISTERED') return 'var(--status-registered)';
    if (s === 'RESALE') return 'var(--status-resale)';
    if (s === 'INVESTOR') return 'var(--status-investor)';
    return 'var(--status-unknown)';
}

let tooltipRAF = null;

function isAvatar3ClubhousePlot(plotNo, project = currentProject) {
    return project === 'avatar3' && String(plotNo).trim() === '6';
}

function showPlotHoverTooltip(e, plotNo) {
    if (tooltipRAF) cancelAnimationFrame(tooltipRAF);
    tooltipRAF = requestAnimationFrame(() => {
        const tooltip = document.getElementById('plotHoverTooltip');
        if (!tooltip) return;
        
        const hoverNo = document.getElementById('hoverPlotNo');
        const hoverStatus = document.getElementById('hoverPlotStatus');
        const hoverArea = document.getElementById('hoverPlotArea');
        const hoverFacing = document.getElementById('hoverPlotFacing');

        if (isAvatar3ClubhousePlot(plotNo)) {
            if (hoverNo) hoverNo.textContent = 'Clubhouse (Plot #6)';
            if (hoverStatus) {
                hoverStatus.textContent = 'CLUBHOUSE • NOT FOR SALE';
                hoverStatus.style.setProperty('--badge-color', '#1e3a8a');
                hoverStatus.style.setProperty('--badge-glow', '#1e3a8a');
                hoverStatus.style.backgroundColor = '#1e3a8a';
            }
            if (hoverArea) hoverArea.textContent = 'Amenity';
            if (hoverFacing) hoverFacing.textContent = 'Clubhouse & Pool';
        } else {
            const dataSource = avatarDataPool[currentProject] || [];
            const detail = dataSource.find(p => String(p.plot_no) === String(plotNo));
            const status = detail ? detail.plot_status : 'AVAILABLE';
            const facing = detail && detail.facing ? detail.facing : 'N/A';
            const area = detail && detail.plot_size ? detail.plot_size + ' Sq. Yds' : 'N/A';
            const color = getStatusColor(status);
            
            if (hoverNo) hoverNo.textContent = `Plot #${plotNo}`;
            if (hoverStatus) {
                hoverStatus.textContent = status;
                hoverStatus.style.setProperty('--badge-color', color);
                hoverStatus.style.setProperty('--badge-glow', color);
                hoverStatus.style.backgroundColor = color;
            }
            if (hoverArea) hoverArea.textContent = area;
            if (hoverFacing) hoverFacing.textContent = facing;
        }
        
        // Position tooltip near cursor with offset to avoid blocking cursor
        const x = e.clientX + 15;
        const y = e.clientY - 15;
        
        tooltip.style.left = `${Math.min(x, window.innerWidth - 170)}px`;
        tooltip.style.top = `${Math.max(y, 10)}px`;
        tooltip.classList.add('show');
    });
}

function hidePlotHoverTooltip() {
    const tooltip = document.getElementById('plotHoverTooltip');
    if (tooltip) tooltip.classList.remove('show');
}

// Register Avatar 3 plot coordinates onto the 1024x576 schematic layout image without altering satellite/3D coordinates.
const AVATAR3_SCHEMATIC_BASE_SCALE_X = 1024 / 2500;
const AVATAR3_SCHEMATIC_BASE_SCALE_Y = 576 / 1579;
const AVATAR3_SCHEMATIC_FIT_AX = 0.978979;
const AVATAR3_SCHEMATIC_FIT_BX = 4.7113;
const AVATAR3_SCHEMATIC_FIT_AY = 1.006351;
const AVATAR3_SCHEMATIC_FIT_BY = -1.6859;

const AVATAR3_SCHEMATIC_COORDS = {"1":[788.6,345.5],"2":[769.8,355.1],"3":[752.9,364.9],"4":[734.0,374.7],"5":[715.6,384.8],"6":[695.3,395.7],"7":[645.5,482.1],"8":[646.0,456.9],"9":[646.2,437.9],"10":[646.4,418.5],"11":[646.0,393.1],"12":[619.8,393.1],"13":[619.9,418.0],"14":[620.7,438.4],"15":[620.4,457.8],"16":[619.8,483.2],"17":[574.9,497.8],"18":[574.8,476.2],"19":[574.8,456.7],"20":[575.5,437.7],"21":[574.2,418.1],"22":[575.0,393.0],"23":[550.6,393.7],"24":[551.8,418.2],"25":[551.8,437.6],"26":[551.8,456.4],"27":[551.3,476.2],"28":[551.7,498.4],"29":[508.1,515.6],"30":[508.0,492.7],"31":[507.9,474.8],"32":[507.7,455.1],"33":[508.0,436.2],"34":[508.1,417.0],"35":[508.1,392.3],"36":[485.8,392.6],"37":[485.9,417.7],"38":[486.3,436.4],"39":[485.8,455.6],"40":[485.8,474.7],"41":[485.1,494.3],"42":[485.4,517.3],"43":[445.0,514.2],"44":[444.8,493.9],"45":[445.1,475.0],"46":[444.4,456.6],"47":[444.9,437.7],"48":[444.2,418.0],"49":[445.1,393.5],"50":[422.6,393.2],"51":[422.1,418.5],"52":[422.9,437.4],"53":[422.6,456.4],"54":[422.0,475.8],"55":[421.5,503.7],"56":[380.9,499.5],"57":[380.9,473.9],"58":[380.1,454.6],"59":[380.4,435.9],"60":[380.4,416.5],"61":[379.9,392.3],"62":[357.6,480.9],"63":[357.3,456.0],"64":[357.8,437.0],"65":[357.9,418.5],"66":[357.3,392.2],"67":[645.5,341.6],"68":[645.2,322.8],"69":[645.0,304.1],"70":[645.2,285.3],"71":[645.2,266.5],"72":[645.4,247.4],"73":[644.8,227.4],"74":[645.3,209.4],"75":[645.4,189.7],"76":[645.5,170.6],"77":[620.1,170.7],"78":[619.7,189.7],"79":[619.6,209.1],"80":[619.5,227.1],"81":[619.4,247.6],"82":[619.4,266.3],"83":[619.1,285.2],"84":[619.0,304.2],"85":[619.6,323.2],"86":[619.3,342.4],"87":[574.7,342.8],"88":[575.0,322.4],"89":[574.9,303.4],"90":[574.5,284.1],"91":[574.7,264.7],"92":[574.0,246.2],"93":[575.7,227.3],"94":[574.1,207.4],"95":[574.9,190.2],"96":[574.9,170.0],"97":[549.7,170.7],"98":[549.5,189.9],"99":[549.4,206.9],"100":[550.6,226.6],"101":[549.4,246.0],"102":[549.5,264.5],"103":[549.4,283.6],"104":[550.0,303.0],"105":[549.8,322.5],"106":[550.8,342.2],"107":[507.0,341.9],"108":[507.3,321.8],"109":[507.3,303.1],"110":[507.5,284.0],"111":[507.4,265.4],"112":[507.6,246.1],"113":[507.3,226.8],"114":[507.3,207.6],"115":[507.8,187.8],"116":[508.2,169.2],"117":[485.8,168.2],"118":[486.0,189.4],"119":[486.1,208.1],"120":[486.3,226.8],"121":[486.1,245.9],"122":[486.3,264.7],"123":[486.5,284.1],"124":[486.0,303.6],"125":[485.9,322.1],"126":[486.4,342.0],"127":[443.3,341.1],"128":[443.3,321.4],"129":[443.4,302.9],"130":[443.5,283.9],"131":[443.5,265.2],"132":[443.5,245.8],"133":[443.4,227.2],"134":[443.5,208.1],"135":[443.5,189.7],"136":[443.1,168.3],"137":[421.4,165.4],"138":[421.8,189.4],"139":[421.8,208.0],"140":[421.5,226.5],"141":[422.1,246.0],"142":[421.8,264.8],"143":[421.4,284.0],"144":[421.7,302.8],"145":[421.5,321.7],"146":[421.5,341.3],"147":[379.6,341.3],"148":[379.1,321.3],"149":[379.7,302.5],"150":[379.4,283.2],"151":[378.8,264.9],"152":[379.6,246.0],"153":[379.6,226.1],"154":[380.1,207.9],"155":[379.6,188.3],"156":[379.3,165.6],"157":[358.0,166.1],"158":[358.2,189.5],"159":[358.6,207.5],"160":[358.5,226.1],"161":[357.4,245.5],"162":[358.2,264.7],"163":[358.3,283.2],"164":[358.2,301.7],"165":[358.3,321.5],"166":[358.4,342.1],"167":[315.3,340.9],"168":[315.5,321.2],"169":[315.6,302.4],"170":[315.3,284.0],"171":[315.4,264.6],"172":[315.5,246.0],"173":[315.4,227.1],"174":[315.9,209.2],"175":[315.5,189.6],"176":[315.6,166.6],"177":[294.7,165.9],"178":[294.5,189.3],"179":[295.1,208.8],"180":[294.4,226.8],"181":[294.7,245.7],"182":[294.7,264.5],"183":[294.6,283.8],"184":[294.7,302.3],"185":[294.7,321.2],"186":[295.1,342.5],"187":[359.1,120.7],"188":[359.0,98.7],"189":[359.2,79.9],"190":[358.6,61.1],"191":[315.8,60.3],"192":[315.6,81.0],"193":[315.3,98.8],"194":[315.4,120.2],"195":[293.8,120.2],"196":[293.7,99.9],"197":[293.8,80.9],"198":[294.0,60.4],"199":[251.9,60.1],"200":[251.3,80.4],"201":[251.4,99.0],"202":[251.8,120.2],"203":[230.1,120.3],"204":[230.2,100.0],"205":[230.1,80.9],"206":[230.2,60.2]};

function getAvatar3SchematicPoint(plotNo, coords) {
    const exact = AVATAR3_SCHEMATIC_COORDS[String(plotNo)];
    if (exact) {
        return { x: exact[0], y: exact[1] };
    }
    const baseX = coords.left * AVATAR3_SCHEMATIC_BASE_SCALE_X;
    const baseY = coords.top * AVATAR3_SCHEMATIC_BASE_SCALE_Y;
    return {
        x: AVATAR3_SCHEMATIC_FIT_AX * baseX + AVATAR3_SCHEMATIC_FIT_BX,
        y: AVATAR3_SCHEMATIC_FIT_AY * baseY + AVATAR3_SCHEMATIC_FIT_BY
    };
}

function invertAvatar3SchematicPoint(x, y) {
    const baseX = (x - AVATAR3_SCHEMATIC_FIT_BX) / AVATAR3_SCHEMATIC_FIT_AX;
    const baseY = (y - AVATAR3_SCHEMATIC_FIT_BY) / AVATAR3_SCHEMATIC_FIT_AY;
    return {
        left: Math.round(baseX / AVATAR3_SCHEMATIC_BASE_SCALE_X),
        top: Math.round(baseY / AVATAR3_SCHEMATIC_BASE_SCALE_Y)
    };
}

function renderPlotDots() {
    queueMicrotask(applySmartFinderHighlights);
    plotsOverlay.innerHTML = '';
    
    const comingSoonOverlay = document.getElementById('comingSoonOverlay');
    const coordsSource = avatarCoordsPool[currentProject] || {};
    const dataSource = avatarDataPool[currentProject] || [];
    
    if (currentProject === 'avatar3') {
        if (comingSoonOverlay) comingSoonOverlay.style.display = 'none';
        if (mapContainer) mapContainer.classList.remove('blurred-layout');
        
        Object.keys(coordsSource).forEach(plotNo => {
            const coords = coordsSource[plotNo];
            const schematicPt = getAvatar3SchematicPoint(plotNo, coords);
            const detail = dataSource.find(p => String(p.plot_no) === String(plotNo));
            const status = detail ? detail.plot_status : 'AVAILABLE';
            
            const dot = document.createElement('button');
            dot.className = 'plot-dot';
            dot.id = `plot-dot-${plotNo}`;
            dot.dataset.plotNo = plotNo;
            dot.dataset.facing = detail && detail.facing ? detail.facing : 'Unknown';
            dot.dataset.status = status;
            
            const isClubhouse = isAvatar3ClubhousePlot(plotNo);
            dot.style.setProperty('--plot-color', isClubhouse ? '#1e3a8a' : getStatusColor(status));
            if (isClubhouse) {
                dot.dataset.clubhouse = 'true';
                dot.setAttribute('aria-disabled', 'true');
                dot.style.cursor = 'default';
                dot.title = 'Clubhouse (Amenity — Not for Sale)';
            }
            if (!isClubhouse && isAdminLoggedIn && detail && (detail.customer_name || detail.lead_source)) {
                dot.style.boxShadow = '0 0 0 2px #3b82f6, 0 0 8px var(--plot-color)';
            }
            if (!isClubhouse && isAdminLoggedIn && simulatedLocks[plotNo]) {
                dot.classList.add('agent-locked');
                dot.title = `Locked by ${simulatedLocks[plotNo].agent} (${simulatedLocks[plotNo].timeAgo}m ago)`;
                const lockBadge = document.createElement('span');
                lockBadge.style.cssText = 'position: absolute; top: -5px; right: -5px; background: #7f1d1d; border: 1px solid #f87171; border-radius: 50%; width: 12px; height: 12px; display: flex; align-items: center; justify-content: center; z-index: 10;';
                lockBadge.innerHTML = '<i class="fa-solid fa-lock" style="font-size: 8px; color: #f87171; margin: 0; padding: 0; line-height: 1;"></i>';
                dot.appendChild(lockBadge);
            }
            dot.style.left = `${schematicPt.x - 8}px`;
            dot.style.top = `${schematicPt.y - 8}px`;
            dot.textContent = plotNo;
            
            // Hover Tooltip Listeners
            dot.addEventListener('mouseenter', (e) => showPlotHoverTooltip(e, plotNo));
            dot.addEventListener('mousemove', (e) => showPlotHoverTooltip(e, plotNo));
            dot.addEventListener('mouseleave', () => hidePlotHoverTooltip());
            
            dot.addEventListener('click', (e) => {
                e.stopPropagation();
                hidePlotHoverTooltip();
                if (isMapperMode) {
                    activeMapperPlot = parseInt(plotNo) || plotNo;
                    if (mapperActivePlot) {
                        mapperActivePlot.value = plotNo;
                    }
                    highlightActiveMapperButton();
                    return;
                }
                if (isClubhouse) return;
                openPlotModal(plotNo);
            });
            
            plotsOverlay.appendChild(dot);
        });
    } else {
        // Avatar 1 or Avatar 2
        if (comingSoonOverlay) comingSoonOverlay.style.display = 'none';
        if (mapContainer) mapContainer.classList.remove('blurred-layout');
        
        Object.keys(coordsSource).forEach(plotNo => {
            const coords = coordsSource[plotNo];
            const detail = dataSource.find(p => String(p.plot_no) === String(plotNo));
            const status = detail ? detail.plot_status : 'AVAILABLE';
            
            const dot = document.createElement('button');
            dot.className = 'plot-dot';
            
            let offset = 8;
            if (currentProject === 'avatar2') {
                dot.classList.add('avatar2-dot');
                offset = 12;
            }
            
            dot.id = `plot-dot-${plotNo}`;
            dot.dataset.plotNo = plotNo;
            dot.dataset.facing = detail && detail.facing ? detail.facing : 'Unknown';
            dot.dataset.status = status;
            
            dot.style.setProperty('--plot-color', getStatusColor(status));
            if (isAdminLoggedIn && detail && (detail.customer_name || detail.lead_source)) {
                dot.style.boxShadow = '0 0 0 2px #3b82f6, 0 0 8px var(--plot-color)';
            }
            if (isAdminLoggedIn && simulatedLocks[plotNo]) {
                dot.classList.add('agent-locked');
                dot.title = `Locked by ${simulatedLocks[plotNo].agent} (${simulatedLocks[plotNo].timeAgo}m ago)`;
                const lockBadge = document.createElement('span');
                lockBadge.style.cssText = 'position: absolute; top: -5px; right: -5px; background: #7f1d1d; border: 1px solid #f87171; border-radius: 50%; width: 12px; height: 12px; display: flex; align-items: center; justify-content: center; z-index: 10;';
                lockBadge.innerHTML = '<i class="fa-solid fa-lock" style="font-size: 8px; color: #f87171; margin: 0; padding: 0; line-height: 1;"></i>';
                dot.appendChild(lockBadge);
            }
            dot.style.left = `${coords.left - offset}px`;
            dot.style.top = `${coords.top - offset}px`;
            dot.textContent = plotNo;
            
            // Hover Tooltip Listeners
            dot.addEventListener('mouseenter', (e) => showPlotHoverTooltip(e, plotNo));
            dot.addEventListener('mousemove', (e) => showPlotHoverTooltip(e, plotNo));
            dot.addEventListener('mouseleave', () => hidePlotHoverTooltip());
            
            dot.addEventListener('click', (e) => {
                e.stopPropagation();
                hidePlotHoverTooltip();
                if (isMapperMode) {
                    activeMapperPlot = parseInt(plotNo) || plotNo;
                    if (mapperActivePlot) {
                        mapperActivePlot.value = plotNo;
                    }
                    highlightActiveMapperButton();
                    return;
                }
                openPlotModal(plotNo);
            });
            
            plotsOverlay.appendChild(dot);
        });
    }

    if (leafletMap) {
        refreshLeafletMarkers();
    }
}

// ----------------------------------------------------
// Map Pan & Zoom Implementation
// ----------------------------------------------------

function setupMapControls() {
    const chromeTarget=target=>target.closest?.('.map-tool-strip,#facingCompass,.map-controls,#floatingLegendCard,.gis-layer-control,.finder-result-banner');
    let pinchStart=null;
    // Mouse dragging to pan
    mapViewport.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return; // Left click only
        if(chromeTarget(e.target)) return;
        isDragging = true;
        startX = e.clientX - panX;
        startY = e.clientY - panY;
        
        mouseDownPos.x = e.clientX;
        mouseDownPos.y = e.clientY;
        
        mapViewport.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        panX = e.clientX - startX;
        panY = e.clientY - startY;
        applyTransform(true); // run transform without transitioning
        fadeMapTip();
    });

    window.addEventListener('mouseup', (e) => {
        if (isDragging) {
            isDragging = false;
            mapViewport.style.cursor = 'grab';
            
            // Check if it was a simple click and not a drag
            const dist = Math.sqrt(Math.pow(e.clientX - mouseDownPos.x, 2) + Math.pow(e.clientY - mouseDownPos.y, 2));
            if (dist < 4) {
                handleMapClick(e);
            }
        }
    });

    // Touch support for mobile panning
    mapViewport.addEventListener('touchstart', (e) => {
        if(chromeTarget(e.target)||isSatelliteActive||is3DViewActive) return;
        if(e.touches.length===2) {
            isDragging=false;
            const rect=mapViewport.getBoundingClientRect();
            const x=(e.touches[0].clientX+e.touches[1].clientX)/2-rect.left;
            const y=(e.touches[0].clientY+e.touches[1].clientY)/2-rect.top;
            pinchStart={distance:Math.hypot(e.touches[1].clientX-e.touches[0].clientX,e.touches[1].clientY-e.touches[0].clientY),scale:zoomScale,x:(x-panX)/zoomScale,y:(y-panY)/zoomScale};
            return;
        }
        if (e.touches.length === 1) {
            isDragging = true;
            startX = e.touches[0].clientX - panX;
            startY = e.touches[0].clientY - panY;
            mouseDownPos.x = e.touches[0].clientX;
            mouseDownPos.y = e.touches[0].clientY;
        }
    });

    mapViewport.addEventListener('touchmove', (e) => {
        if(pinchStart&&e.touches.length===2) {
            e.preventDefault();
            const rect=mapViewport.getBoundingClientRect();
            const distance=Math.hypot(e.touches[1].clientX-e.touches[0].clientX,e.touches[1].clientY-e.touches[0].clientY);
            zoomScale=Math.min(3,Math.max(minPresetZoomScale,pinchStart.scale*distance/Math.max(1,pinchStart.distance)));
            panX=(e.touches[0].clientX+e.touches[1].clientX)/2-rect.left-pinchStart.x*zoomScale;
            panY=(e.touches[0].clientY+e.touches[1].clientY)/2-rect.top-pinchStart.y*zoomScale;
            applyTransform(true);return;
        }
        if (!isDragging || e.touches.length !== 1) return;
        panX = e.touches[0].clientX - startX;
        panY = e.touches[0].clientY - startY;
        applyTransform(true);
        fadeMapTip();
    },{passive:false});

    mapViewport.addEventListener('touchend', (e) => {
        if(pinchStart){pinchStart=null;isDragging=false;return;}
        if (isDragging) {
            isDragging = false;
            if (e.changedTouches.length === 1) {
                const dist = Math.sqrt(Math.pow(e.changedTouches[0].clientX - mouseDownPos.x, 2) + Math.pow(e.changedTouches[0].clientY - mouseDownPos.y, 2));
                if (dist < 4) {
                    handleMapClick(e.changedTouches[0]);
                }
            }
        }
    });
    mapViewport.addEventListener('touchcancel',()=>{pinchStart=null;isDragging=false;});

    // Scroll wheel to zoom
    mapViewport.addEventListener('wheel', (e) => {
        e.preventDefault();
        
        const zoomIntensity = 0.12;
        const mouseX = e.clientX - mapViewport.getBoundingClientRect().left;
        const mouseY = e.clientY - mapViewport.getBoundingClientRect().top;
        
        // Calculate map coordinates under mouse before zoom
        const mapX = (mouseX - panX) / zoomScale;
        const mapY = (mouseY - panY) / zoomScale;
        
        // Zoom factor update - clamp minimum to preset fit scale (no zoom out smaller than preset)
        const zoomFactor = e.deltaY < 0 ? (1 + zoomIntensity) : (1 - zoomIntensity);
        const minAllowed = minPresetZoomScale || 0.8;
        zoomScale = Math.min(Math.max(zoomScale * zoomFactor, minAllowed), 3.0);
        
        // Recalculate pan offset to keep map coordinates centered under cursor
        panX = mouseX - mapX * zoomScale;
        panY = mouseY - mapY * zoomScale;
        
        applyTransform();
        fadeMapTip();
    }, { passive: false });

    // Buttons actions
    document.getElementById('zoomInBtn').addEventListener('click', () => {
        if (is3DViewActive) { window.zoom3DCamera?.(0.85); return; }
        if (isSatelliteActive) { leafletMap?.zoomIn(); return; }
        adjustZoom(1.25);
    });

    document.getElementById('zoomOutBtn').addEventListener('click', () => {
        if (is3DViewActive) { window.zoom3DCamera?.(1.18); return; }
        if (isSatelliteActive) { leafletMap?.zoomOut(); return; }
        adjustZoom(0.8);
    });

    const recenterBtn = document.getElementById('recenterBtn') || document.getElementById('zoomResetBtn');
    if (recenterBtn) {
        recenterBtn.addEventListener('click', (e) => {
            if (is3DViewActive) { window.reset3DCamera?.(); return; }
            if (isSatelliteActive) {
                if (leafletMap) {
                    e.stopPropagation();
                    const activeLoc = getActiveProjectCenter();
                    fitSatelliteLayout();
                }
            } else {
                fitMapToViewport();
            }
        });
    }

    const floatLegendHeader = document.getElementById('floatingLegendHeader');
    const floatLegendCard = document.getElementById('floatingLegendCard');
    if (floatLegendHeader && floatLegendCard) {
        floatLegendHeader.addEventListener('click', (e) => {
            e.stopPropagation();
            floatLegendCard.classList.toggle('collapsed');
        });
    }
}

function adjustZoom(factor) {
    const rect = mapViewport.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    
    const mapX = (centerX - panX) / zoomScale;
    const mapY = (centerY - panY) / zoomScale;
    
    const minAllowed = minPresetZoomScale || 0.8;
    zoomScale = Math.min(Math.max(zoomScale * factor, minAllowed), 3.0);
    
    panX = centerX - mapX * zoomScale;
    panY = centerY - mapY * zoomScale;
    
    applyTransform();
    fadeMapTip();
}

function fitMapToViewport() {
    const shell=document.body.classList.contains('layout-shell');
    const small=window.innerWidth<=992;
    const fitLeft=shell&&!small?(document.getElementById('floatingLegendCard')?.classList.contains('collapsed')?186:(document.getElementById('floatingLegendCard')?.getBoundingClientRect().width||224)+36):12;
    const fitTop=shell?(small?104:112):0;
    let vWidth = mapViewport.clientWidth-(shell?(small?(window.innerWidth>=600?84:24):fitLeft+72):0);
    const vHeight = mapViewport.clientHeight-(shell?(fitTop+(small?(window.innerWidth>=600?124:(document.body.classList.contains('finder-results-visible')?266:188)):72)):0);
    
    let height = 576;
    if (currentProject === 'avatar2') {
        height = 646;
    } else if (currentProject === 'avatar1') {
        height = 647;
    }
    
    // Use full tablet width when the contained image naturally clears the zoom stack.
    if(shell && small && window.innerWidth>=600){
        const fullWidth=mapViewport.clientWidth-24;
        const candidateScale=Math.min(fullWidth/1024,vHeight/height)*.985;
        const candidateBottom=fitTop+(vHeight+height*candidateScale)/2+vHeight*.012;
        const zoomTop=document.querySelector('.map-controls').getBoundingClientRect().top-mapViewport.getBoundingClientRect().top;
        if(candidateBottom<=zoomTop-16)vWidth=fullWidth;
    }
    // Background original dims: width: 1024, height: dynamic
    const fitScale = Math.min(vWidth / 1024, vHeight / height) * (document.body.classList.contains('layout-shell') ? 0.985 : 0.95);
    minPresetZoomScale = Math.max(fitScale, 0.1);
    zoomScale = minPresetZoomScale;
    
    // Centering calculations
    panX = (vWidth - 1024 * zoomScale) / 2+(shell?fitLeft:0);
    panY = (vHeight - height * zoomScale) / 2+fitTop;
    // Avatar 3's approved framing sits slightly below the viewport center.
    if (currentProject === 'avatar3') {
        panY += Math.min(vHeight * 0.012, Math.max(0, panY));
    }
    
    applyTransform();
}

let transformRAF = null;

function applyTransform(noTransition = false) {
    if (transformRAF) cancelAnimationFrame(transformRAF);
    transformRAF = requestAnimationFrame(() => {
        if (noTransition) {
            mapContainer.style.transition = 'none';
        } else {
            mapContainer.style.transition = 'transform 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94)';
        }
        mapContainer.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoomScale})`;
    });
}

function fadeMapTip() {
    // Controlled by setupMapTipTimer for full 10-second display
}

// ----------------------------------------------------
// Search Bar Logic
// ----------------------------------------------------

function setupSearch() {
    const submitSearch = () => {
        const query = searchInput.value.trim();
        const plotNo = /^\d+$/.test(query) ? String(Number(query)) : query;
        if (!(avatarCoordsPool[currentProject] || {})[plotNo]) {
            searchSuggestions.textContent = 'No plot found. Enter a valid plot number.';
            searchSuggestions.style.display = 'block';
            return;
        }
        if(!document.getElementById('facingCompass')) {activeFilters.facing = null;activeFilters.status = null;}
        document.querySelectorAll('.filter-pill.active, .legend-item.active').forEach(el => el.classList.remove('active'));
        searchInput.value = plotNo;
        searchInput.blur();
        searchClearBtn.style.display = 'block';
        searchSuggestions.style.display = 'none';
        sidebar.classList.remove('show');
        document.querySelector('.sidebar-backdrop')?.classList.remove('active');
        focusOnPlot(plotNo);
    };
    document.getElementById('searchPlotBtn')?.addEventListener('click', submitSearch);
    searchInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); submitSearch(); }
    });
    searchInput.addEventListener('input', (e) => {
        const val = e.target.value.trim().toLowerCase();
        
        if (val.length > 0) {
            searchClearBtn.style.display = 'block';
            renderSearchSuggestions(val);
        } else {
            searchClearBtn.style.display = 'none';
            searchSuggestions.style.display = 'none';
            
            // Remove active highlighters
            document.querySelectorAll('.plot-dot.highlighted').forEach(dot => {
                dot.classList.remove('highlighted');
            });
            
            activeSearchPlot = null;
            applyFilters();
        }
    });

    searchClearBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchClearBtn.style.display = 'none';
        searchSuggestions.style.display = 'none';
        
        // Remove active highlighters
        document.querySelectorAll('.plot-dot.highlighted').forEach(dot => {
            dot.classList.remove('highlighted');
        });
        
        activeSearchPlot = null;
        applyFilters();
    });

    // Close suggestions dropdown when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.search-box') && !e.target.closest('#searchSuggestions') && !e.target.closest('#searchPlotBtn')) {
            searchSuggestions.style.display = 'none';
        }
    });
}

function renderSearchSuggestions(query) {
    const coordsSource = avatarCoordsPool[currentProject] || {};
    const matches = Object.keys(coordsSource)
        .filter(no => !isAvatar3ClubhousePlot(no) && no.toLowerCase().startsWith(query))
        .slice(0, 5); // Max 5 suggestions
        
    if (matches.length > 0) {
        searchSuggestions.innerHTML = '';
        matches.forEach(plotNo => {
            const dataSource = avatarDataPool[currentProject] || [];
            const detail = dataSource.find(p => String(p.plot_no) === String(plotNo));
            const status = detail ? detail.plot_status : 'AVAILABLE';
            
            const div = document.createElement('div');
            div.className = 'suggestion-item';
            div.innerHTML = `
                <span>Plot <strong>${plotNo}</strong></span>
                <span style="color: ${getStatusColor(status)}; font-size: 11px; font-weight: 700;">${status}</span>
            `;
            
            div.addEventListener('click', () => {
                focusOnPlot(plotNo);
                searchInput.value = plotNo;
        searchInput.blur();
                searchSuggestions.style.display = 'none';
            });
            searchSuggestions.appendChild(div);
        });
        searchSuggestions.style.display = 'block';
    } else {
        searchSuggestions.style.display = 'none';
    }
}

function focusOnPlot(plotNo) {
    const coordsSource = avatarCoordsPool[currentProject] || {};
    const coords = coordsSource[plotNo];
    if (!coords) return;
    selectedVisitPlot = {project:currentProject,plotNo:String(plotNo)};
    if(!document.getElementById('facingCompass')) {activeFilters.facing = null;activeFilters.status = null;}
    document.querySelectorAll('.filter-pill.active, .legend-item.active').forEach(el => el.classList.remove('active'));
    sidebar.classList.remove('show');
    document.querySelector('.sidebar-backdrop')?.classList.remove('active');
    
    // Set active search plot and filter out all other plot dots
    activeSearchPlot = plotNo;
    applyFilters();
    
    // Highlight Target Dot (2D)
    document.querySelectorAll('.plot-dot.highlighted').forEach(dot => {
        dot.classList.remove('highlighted');
    });
    
    const dot = document.getElementById(`plot-dot-${plotNo}`);
    if (dot) dot.classList.add('highlighted');

    if (is3DViewActive && window.select3DPlot) { window.select3DPlot(String(plotNo), true); return; }

    // Leaflet Satellite Focus & Highlight
    if (leafletMap) {
        document.querySelectorAll('.leaflet-plot-marker.highlighted').forEach(m => {
            m.classList.remove('highlighted');
        });
        const markerEl = document.getElementById(`leaflet-plot-marker-${plotNo}`);
        if (markerEl) markerEl.classList.add('highlighted');
        
        let width2D = 2500;
        let height2D = 1579;
        if (currentProject === 'avatar2') {
            width2D = 1024;
            height2D = 646;
        } else if (currentProject === 'avatar1') {
            width2D = 1024;
            height2D = 647;
        }
        const lng = siteBounds.west + (coords.left / width2D) * (siteBounds.east - siteBounds.west);
        const lat = siteBounds.north - (coords.top / height2D) * (siteBounds.north - siteBounds.south);
        
        const target=document.querySelector(`svg [data-plot="${plotNo}"]`);
        if(target && isSatelliteActive) {
            const rect=target.getBoundingClientRect(), mapRect=leafletMap.getContainer().getBoundingClientRect();
            leafletMap.setView(leafletMap.containerPointToLatLng([rect.left+rect.width/2-mapRect.left, rect.top+rect.height/2-mapRect.top]),19);
        } else leafletMap.setView([lat, lng], 19);
    }
    
    let x2d = coords.left;
    let y2d = coords.top;
    if (currentProject === 'avatar3') {
        const schematicPt = getAvatar3SchematicPoint(plotNo, coords);
        x2d = schematicPt.x;
        y2d = schematicPt.y;
    }
    
    // Zoom close and Center on coordinates
    zoomScale = 2.0; // close up zoom
    const vWidth = mapViewport.clientWidth;
    const vHeight = mapViewport.clientHeight - (document.body.classList.contains("layout-shell") ? 64 : 0);
    
    panX = vWidth / 2 - x2d * zoomScale;
    panY = vHeight / 2 - y2d * zoomScale;
    
    applyTransform();
    
    // Open plot details modal (disabled for Plot 6 Clubhouse amenity)
    if (isAvatar3ClubhousePlot(plotNo)) return;
    openPlotModal(plotNo);
}

// ----------------------------------------------------
// Filtering & Legend Systems
// ----------------------------------------------------

function setupFilters() {
    // Facing pills filters
    facingFilterGrid.addEventListener('click', (e) => {
        const pill = e.target.closest('.filter-pill');
        if (!pill) return;
        
        const isAlreadyActive = pill.classList.contains('active');
        activeSearchPlot = null;
        searchInput.value = '';
        searchClearBtn.style.display = 'none';
        document.querySelectorAll('.plot-dot.highlighted').forEach(dot => dot.classList.remove('highlighted'));
        
        // Remove active state from other pills
        document.querySelectorAll('.filter-pill').forEach(btn => btn.classList.remove('active'));
        
        if (isAlreadyActive) {
            activeFilters.facing = null;
        } else {
            pill.classList.add('active');
            activeFilters.facing = pill.dataset.facing;
        }
        
        applyFilters();
    });

    document.getElementById('facingResetBtn')?.addEventListener('click', () => {
        document.querySelectorAll('.filter-pill').forEach(btn => btn.classList.remove('active'));
        activeFilters.facing = null;
        applyFilters();
    });
}

function matchesPlotFacing(facing, selected) {
    if(Array.isArray(selected)) return selected.some(value=>matchesPlotFacing(facing,value));
    const directions = value => String(value).toLowerCase().match(/north|south|east|west/g) || [];
    const actual = directions(facing);
    const wanted = directions(selected);
    return wanted.length > 0 && actual.length === wanted.length && wanted.every(direction => actual.includes(direction));
}

document.addEventListener('facing-selection-changed',event=>{
    activeFilters.facing=event.detail.facings.length?event.detail.facings:null;
    applyFilters();
});
function applyFilters() {
    document.querySelectorAll('.floating-legend-item').forEach(row=>{
        const selected=activeFilters.status===row.dataset.status;
        row.classList.toggle('active',selected);
        row.setAttribute('aria-pressed',String(selected));
    });
    const dots = document.querySelectorAll('.plot-dot');
    
    dots.forEach(dot => {
        const plotNo = dot.dataset.plotNo;
        const facing = dot.dataset.facing;
        const status = dot.dataset.status;
        
        let matchesFacing = true;
        let matchesStatus = true;
        let matchesSearch = true;
        
        // 1. Check Search Filter
        if (activeSearchPlot) {
            matchesSearch = String(plotNo) === String(activeSearchPlot);
        }
        
        // 2. Check Facing Filter
        if (activeFilters.facing) {
            matchesFacing = matchesPlotFacing(facing, activeFilters.facing);
        }
        
        // 3. Check Status Filter
        if (activeFilters.status) {
            matchesStatus = String(status).toLowerCase().trim() === activeFilters.status.toLowerCase().trim() || (currentProject==='avatar3' && activeFilters.status==='AVAILABLE' && ['MORTGAGE','MORTAGAGE','RESALE'].includes(String(status).toUpperCase()));
        }
        
        const finderMatch=!Array.isArray(window.smartFinderPlotNumbers)||window.smartFinderPlotNumbers.includes(String(plotNo));
        dot.disabled=!(matchesFacing && matchesStatus && matchesSearch && finderMatch);
        dot.tabIndex=dot.disabled?-1:0;
        dot.classList.toggle('facing-highlighted', Boolean(activeFilters.facing) && matchesFacing && matchesStatus && matchesSearch);
        dot.classList.remove('filtered-out', 'search-filtered');
        // Apply filtered visibility
        if (matchesFacing && matchesStatus && matchesSearch && finderMatch) {
            dot.classList.remove('filtered-out');
            dot.classList.remove('search-filtered');
        } else {
            if (activeSearchPlot && !matchesSearch) {
                dot.classList.add('search-filtered');
            } else {
                dot.classList.remove('search-filtered');
                dot.classList.add('filtered-out');
            }
        }
    });

    document.querySelectorAll('svg [data-plot]').forEach(element=>{
        const plot=(avatarDataPool.avatar3 || []).find(row=>String(row.plot_no)===element.dataset.plot);
        if (!plot) return;
        const status=String(plot.plot_status || '').toUpperCase();
        const matchesStatus=!activeFilters.status || status===activeFilters.status || (activeFilters.status==='AVAILABLE' && ['MORTGAGE','MORTAGAGE','RESALE'].includes(status));
        const matchesFacing=!activeFilters.facing || matchesPlotFacing(plot.facing,activeFilters.facing);
        const searchMatch=!activeSearchPlot || String(plot.plot_no)===String(activeSearchPlot);
        element.classList.toggle('filtered-out',!(matchesStatus && matchesFacing && searchMatch));
    });
    window.avatar3FacingPlotNumbers = activeFilters.facing ? (avatarDataPool.avatar3 || []).filter(plot=>matchesPlotFacing(plot.facing,activeFilters.facing)).map(plot=>String(plot.plot_no)) : null;
    window.avatar3SearchPlotNumber=activeSearchPlot;
    window.setAvatar3StatusFilter?.(activeFilters.status || 'ALL');
    const matching=(avatarDataPool[currentProject]||[]).filter(plot=> (!activeFilters.facing || matchesPlotFacing(plot.facing,activeFilters.facing)) && (!activeFilters.status || String(plot.plot_status).toUpperCase()===activeFilters.status || (activeFilters.status==='AVAILABLE' && ['MORTGAGE','MORTAGAGE','RESALE'].includes(String(plot.plot_status).toUpperCase()))) && (!activeSearchPlot || String(plot.plot_no)===String(activeSearchPlot)) && (!Array.isArray(window.smartFinderPlotNumbers) || window.smartFinderPlotNumbers.includes(String(plot.plot_no))));
    if(Array.isArray(window.smartFinderPlotNumbers)){const resultCount=document.getElementById('matchedPlotCount');if(resultCount)resultCount.textContent=String(matching.length);}
    document.dispatchEvent(new CustomEvent('plot-filters-changed',{detail:{facings:activeFilters.facing||[],count:matching.length,total:(avatarDataPool[currentProject]||[]).length}}));
    // Synchronize filters on Leaflet markers
    if (leafletMap) {
        Object.keys(leafletMarkers).forEach(plotNo => {
            const marker = leafletMarkers[plotNo];
            const el = marker.getElement();
            if (el) {
                applyLeafletMarkerFilters(marker, el);
            }
        });
    }
}

// ----------------------------------------------------
// Details Modal Functions
// ----------------------------------------------------

function formatNotesList(notes) {
    if (!Array.isArray(notes) || notes.length === 0) return '<div style="color: var(--text-muted); font-style: italic;">No notes recorded.</div>';
    return notes.map(note => `<div style="border-bottom: 1px solid rgba(255,255,255,0.05); padding-bottom: 4px; margin-bottom: 4px; font-size: 11px; word-break: break-word;">${note}</div>`).join('');
}

function escapeDocumentText(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function showDocumentPreview(html, title) {
    document.getElementById('documentPreviewDialog')?.remove();
    const previousFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.id = 'documentPreviewDialog';
    dialog.className = 'document-preview-dialog';
    dialog.setAttribute('aria-label', title);
    const header = document.createElement('header');
    const heading = document.createElement('h3');
    heading.textContent = title;
    const print = document.createElement('button');
    print.type = 'button'; print.textContent = 'Print / Save PDF';
    print.addEventListener('click', () => frame.contentWindow.print());
    const close = document.createElement('button');
    close.type = 'button'; close.textContent = 'Close';
    close.setAttribute('aria-label', 'Close document preview');
    const frame = document.createElement('iframe');
    frame.title = title;
    // Keep generated document code isolated; permit its print dialog and share links.
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-modals allow-popups');
    frame.srcdoc = html;
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { dialog.remove(); previousFocus?.focus(); });
    const actions = document.createElement('div'); actions.className = 'document-preview-actions';
    actions.append(print, close); header.append(heading, actions); dialog.append(header, frame);
    document.body.append(dialog); dialog.showModal(); close.focus();
}

function exportPriceQuote(plotNo, customTerms) {
    const item = plotData.find(p => String(p.plot_no) === String(plotNo)) || {
        plot_no: plotNo,
        plot_size: '200',
        facing: 'East',
        plot_status: 'AVAILABLE',
        customer_name: ''
    };

    const plotAreaYds = parseFloat(String(item.plot_size || '').replace(/[^0-9.]/g, '')) || 200;
    const facingStr = item.facing || 'EAST';
    const facingUpper = facingStr.toUpperCase().trim();

    // Corner plot facings: North-East, North-West, South-East, South-West, NE, NW, SE, SW, Corner
    const isCornerFacing = facingUpper.includes('NORTH-EAST') || facingUpper.includes('NORTH-WEST') || 
                           facingUpper.includes('SOUTH-EAST') || facingUpper.includes('SOUTH-WEST') ||
                           facingUpper.includes('NORTHEAST') || facingUpper.includes('NORTHWEST') || 
                           facingUpper.includes('SOUTHEAST') || facingUpper.includes('SOUTHWEST') ||
                           facingUpper.includes('NE') || facingUpper.includes('NW') || 
                           facingUpper.includes('SE') || facingUpper.includes('SW') ||
                           facingUpper.includes('CORNER');

    const isCorner = (item.is_corner === true) ||
                     isCornerFacing ||
                     (item.remarks && String(item.remarks).toUpperCase().includes('CORNER')) ||
                     (currentProject === 'avatar2' && ['45', '53', '96'].includes(String(item.plot_no))) ||
                     (currentProject === 'avatar1' && ['85'].includes(String(item.plot_no)));

    // Pure East facing plots (ONLY for pure East plots, excluding Corner plots like North-East / South-East)
    const isEast = (facingUpper === 'EAST' || facingUpper === 'EAST FACING' || (facingUpper.includes('EAST') && !isCorner));

    const isMortgage = (item.plot_status && String(item.plot_status).toUpperCase().includes('MORTGAGE')) ||
                       (item.remarks && String(item.remarks).toUpperCase().includes('MORTGAGE')) ||
                       (item.facing && String(item.facing).toUpperCase().includes('MORTGAGE')) ||
                       (item.is_mortgage === true);
    const customerName = item.customer_name || '';

    const projectMeta = projectMetadata[currentProject] || { title: currentProject === 'avatar1' ? "Aspirealty AVATAR 1" : "Aspirealty AVATAR 2" };
    
    // Base Price per sq. yard: Avatar 1 = ₹14,499, Avatar 2 & others = ₹15,499
    const defaultBaseRate = (currentProject === 'avatar1') ? 14499 : 15499;

    const stdEastRate = isEast ? 200 : 0;
    const stdCornerRate = isCorner ? 500 : 0;
    const stdMortgageRate = isMortgage ? 300 : 0;

    const stdFullListRate = defaultBaseRate + stdEastRate + stdCornerRate + stdMortgageRate;
    const stdFullListTotal = Math.round(plotAreaYds * stdFullListRate);

    const waiveEast = customTerms ? !!customTerms.waiveEast : false;
    const waiveCorner = customTerms ? !!customTerms.waiveCorner : false;
    const waiveMortgage = customTerms ? !!customTerms.waiveMortgage : false;

    const initialEastRate = (isEast && !waiveEast) ? 200 : 0;
    const initialCornerRate = (isCorner && !waiveCorner) ? 500 : 0;
    const initialMortgageRate = (isMortgage && !waiveMortgage) ? 300 : 0;

    const closingRate = (customTerms && customTerms.netRate !== undefined) ? customTerms.netRate : defaultBaseRate;
    const spotDiscount = (customTerms && customTerms.spotDiscount !== undefined) ? customTerms.spotDiscount : 0;

    const initialEffectiveRate = closingRate + initialEastRate + initialCornerRate + initialMortgageRate;
    const grandTotalAmount = (customTerms && customTerms.totalAmount !== undefined) 
        ? customTerms.totalAmount 
        : Math.max(0, Math.round(plotAreaYds * initialEffectiveRate) - spotDiscount);

    const initialDiscountPerSqYd = Math.max(0, stdFullListRate - Math.round(grandTotalAmount / plotAreaYds));

    const initialBankTotal = Math.round(plotAreaYds * 3000);
    const initialCashTotal = Math.max(0, grandTotalAmount - initialBankTotal);
    const initialCashRate = plotAreaYds > 0 ? Math.max(0, Math.round(initialCashTotal / plotAreaYds)) : 0;

    const initialBooking = 100000;
    const initialAmt1 = Math.round(grandTotalAmount * 0.25);
    const initialAmt2 = Math.max(0, grandTotalAmount - initialBooking - initialAmt1);

    const initialReg75 = Math.round(initialBankTotal * 0.075);
    const initialMutation = Math.max(800, Math.round(initialBankTotal * 0.001));
    const initialRegTotal = initialReg75 + 1000 + 100 + 50 + 5000 + initialMutation;

    const fmt = (v) => '₹ ' + Math.round(v).toLocaleString('en-IN');

    const todayStr = new Date().toLocaleDateString('en-GB').replace(/\//g, '.');

    const quoteHtml = `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Price Quote - Plot #${item.plot_no} - ${escapeDocumentText(projectMeta.title)}</title>
            <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700;800&display=swap" rel="stylesheet">
            <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
            <style>
                * {
                    box-sizing: border-box;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                    color-adjust: exact !important;
                }
                body {
                    font-family: 'Outfit', sans-serif;
                    background: #f1f5f9;
                    color: #0f172a;
                    margin: 0;
                    padding: 15px;
                    font-size: 11px;
                }
                .no-print {
                    max-width: 820px;
                    margin: 0 auto 15px auto;
                }
                .btn-print-quote {
                    background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
                    color: #ffffff;
                    border: none;
                    padding: 12px 28px;
                    font-size: 14px;
                    font-weight: 800;
                    border-radius: 8px;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    gap: 10px;
                    box-shadow: 0 4px 14px rgba(15, 23, 42, 0.25);
                    transition: transform 0.2s, box-shadow 0.2s;
                }
                .btn-print-quote:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 6px 20px rgba(15, 23, 42, 0.35);
                }

                [contenteditable="true"] {
                    transition: background 0.15s, outline 0.15s;
                    border-radius: 3px;
                }
                [contenteditable="true"]:hover {
                    outline: 1.5px dashed #2563eb !important;
                    background-color: rgba(37, 99, 235, 0.08) !important;
                    cursor: text;
                }
                [contenteditable="true"]:focus {
                    outline: 2px solid #1d4ed8 !important;
                    background-color: #ffffff !important;
                }

                .quote-container {
                    max-width: 820px;
                    margin: 0 auto;
                    background: #ffffff;
                    border: 2px solid #0f172a;
                    padding: 18px 24px;
                    box-shadow: 0 4px 20px rgba(0,0,0,0.06);
                    page-break-inside: avoid;
                }
                .quote-banner {
                    background: #e2e8f0 !important;
                    border: 1.5px solid #0f172a;
                    text-align: center;
                    font-size: 20px;
                    font-weight: 800;
                    padding: 5px;
                    margin-bottom: -1px;
                    position: relative;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                .quote-date {
                    position: absolute;
                    right: 12px;
                    top: 8px;
                    font-size: 11px;
                    font-weight: 700;
                }
                .section-header-banner {
                    background: #f1f5f9 !important;
                    border: 1.5px solid #0f172a !important;
                    padding: 3.5px 10px;
                    font-weight: 800;
                    text-align: center;
                    font-size: 11.5px;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                .q-table {
                    width: 100%;
                    border-collapse: collapse;
                    margin-bottom: -1px;
                    page-break-inside: avoid;
                }
                .q-table th, .q-table td {
                    border: 1.5px solid #0f172a;
                    padding: 3.5px 8px;
                    font-size: 11px;
                    text-align: left;
                }
                .q-table th {
                    background: #f1f5f9 !important;
                    font-weight: 700;
                    color: #0f172a;
                    text-transform: uppercase;
                    font-size: 10.5px;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                .bg-blue {
                    background: #c2ecff !important;
                    font-weight: 700;
                    color: #0f172a !important;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                .bg-yellow, .bg-yellow-highlight {
                    background: #fef08a !important;
                    font-weight: 800;
                    color: #0f172a !important;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                .bg-green {
                    background: #f8fafc !important;
                    font-weight: 800;
                    font-size: 11.5px;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                .notes-block {
                    font-size: 9.5px;
                    font-weight: 700;
                    line-height: 1.4;
                    border: 1.5px solid #0f172a !important;
                    padding: 6px 10px;
                }
                .notes-title { color: #0f172a; font-weight: 800; }
                .red-heading { color: #dc2626; font-weight: 800; font-size: 10.5px; }
                .reg-table {
                    width: 70% !important;
                }
                .reg-table th, .reg-table td {
                    padding: 2.5px 6px !important;
                    font-size: 9px !important;
                }
                .reg-table .red-heading {
                    font-size: 9px !important;
                }
                .sig-row {
                    display: flex;
                    justify-content: space-between;
                    margin-top: 18px;
                    padding-top: 6px;
                    font-weight: 800;
                    font-size: 11px;
                    page-break-inside: avoid;
                }

                @media print {
                    @page {
                        size: A4 portrait;
                        margin: 4mm 6mm;
                    }
                    html, body {
                        background: #ffffff !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        width: 100% !important;
                        height: 100% !important;
                        overflow: hidden !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    .no-print { display: none !important; }
                    .quote-container {
                        border: none !important;
                        padding: 0 !important;
                        max-width: 100% !important;
                        width: 100% !important;
                        box-shadow: none !important;
                        margin: 0 !important;
                        page-break-inside: avoid !important;
                    }
                    [contenteditable="true"] {
                        outline: none !important;
                    }
                }
            </style>
        </head>
        <body>
            <div class="quote-container">
                <div class="quote-banner">
                    <span contenteditable="true">Price Quote</span>
                    <span class="quote-date">DATE: <span id="lblDate" contenteditable="true">${todayStr}</span></span>
                </div>

                <!-- Client Info Table -->
                <table class="q-table">
                    <tr>
                        <td style="width: 20%; font-weight: 700; background: #f8fafc;" contenteditable="true">Client Name</td>
                        <td style="width: 80%; font-weight: 700;" class="bg-blue" id="lblClientName" contenteditable="true">${escapeDocumentText(customerName || '-')}</td>
                    </tr>
                    <tr>
                        <td style="font-weight: 700; background: #f8fafc;" contenteditable="true">Address</td>
                        <td id="lblAddress" class="bg-blue" contenteditable="true">-</td>
                    </tr>
                </table>

                <!-- Project & Closing Price Table -->
                <table class="q-table">
                    <thead>
                        <tr>
                            <th style="width: 24%;" contenteditable="true">Project Name</th>
                            <th style="width: 11%; text-align: center;" contenteditable="true">Plot No.</th>
                            <th style="width: 14%; text-align: center;" contenteditable="true">Total sq.yds</th>
                            <th style="width: 15%; text-align: center;" contenteditable="true">Facing</th>
                            <th style="width: 18%; text-align: right;" contenteditable="true">Per sq.yd.</th>
                            <th style="width: 18%; text-align: right;" contenteditable="true">Total Price</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td style="font-weight: 800;" contenteditable="true">${escapeDocumentText(projectMeta.title)}</td>
                            <td style="font-weight: 700; text-align: center;" contenteditable="true">${item.plot_no}</td>
                            <td style="font-weight: 700; text-align: center;" id="lblTopPlotArea" contenteditable="true">${plotAreaYds}</td>
                            <td style="font-weight: 700; text-align: center; text-transform: uppercase;" contenteditable="true">${escapeDocumentText(facingStr)}</td>
                            <td style="text-align: right;" id="lblPerSqYd" contenteditable="true">${fmt(defaultBaseRate)}</td>
                            <td class="bg-yellow-highlight" style="text-align: right; font-weight: 700;" id="lblOriginalTotalCost" contenteditable="true">${fmt(Math.round(plotAreaYds * defaultBaseRate))}</td>
                        </tr>
                    </tbody>
                </table>

                <!-- Extras & Additional Charges Table -->
                <div class="section-header-banner" style="margin-top: 10px;" contenteditable="true">Extras &amp; Premium Charges (If Applicable)</div>
                <table class="q-table">
                    <thead>
                        <tr>
                            <th style="width: 45%;" contenteditable="true">Particulars / Add-on</th>
                            <th style="width: 25%; text-align: center;" contenteditable="true">Rate / Sq.yd</th>
                            <th style="width: 30%; text-align: right;" contenteditable="true">Total Extra Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td contenteditable="true">East Plot Premium</td>
                            <td style="text-align: center;" class="bg-blue" id="lblEastRate" contenteditable="true">${fmt(initialEastRate)}</td>
                            <td style="text-align: right;" class="bg-blue" id="lblEastTotal" contenteditable="true">${fmt(plotAreaYds * initialEastRate)}</td>
                        </tr>
                        <tr>
                            <td contenteditable="true">Corner Plot Premium</td>
                            <td style="text-align: center;" class="bg-blue" id="lblCornerRate" contenteditable="true">${fmt(initialCornerRate)}</td>
                            <td style="text-align: right;" class="bg-blue" id="lblCornerTotal" contenteditable="true">${fmt(plotAreaYds * initialCornerRate)}</td>
                        </tr>
                        <tr>
                            <td contenteditable="true">Mortgage Plot Charge</td>
                            <td style="text-align: center;" class="bg-blue" id="lblMortgageRate" contenteditable="true">${fmt(initialMortgageRate)}</td>
                            <td style="text-align: right;" class="bg-blue" id="lblMortgageTotal" contenteditable="true">${fmt(plotAreaYds * initialMortgageRate)}</td>
                        </tr>
                        <tr>
                            <td contenteditable="true">Bank Loan Processing Extra</td>
                            <td style="text-align: center;" class="bg-blue" id="lblBankLoanRate" contenteditable="true">₹ 0</td>
                            <td style="text-align: right;" class="bg-blue" id="lblBankLoanTotal" contenteditable="true">₹ 0</td>
                        </tr>
                        <tr class="bg-yellow-highlight">
                            <td style="font-weight: 800;" contenteditable="true">TOTAL PLOT VALUE (WITH ADD-ONS)</td>
                            <td style="text-align: center; font-weight: 800;" id="lblTotalValueRate" contenteditable="true">${fmt(stdFullListRate)}</td>
                            <td style="text-align: right; font-weight: 800;" id="lblTotalValueTotal" contenteditable="true">${fmt(stdFullListTotal)}</td>
                        </tr>
                    </tbody>
                </table>

                <!-- Price Quotation Table -->
                <div class="section-header-banner" style="margin-top: 10px;" contenteditable="true">Price Quotation</div>
                <table class="q-table">
                    <thead>
                        <tr>
                            <th style="width: 20%; text-align: center;" contenteditable="true">Total sq.yds</th>
                            <th style="width: 25%; text-align: right;" contenteditable="true">Closing Price</th>
                            <th style="width: 25%; text-align: right;" contenteditable="true">Discount</th>
                            <th style="width: 30%; text-align: right;" contenteditable="true">Total Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td class="bg-blue" style="text-align: center;" id="lblPlotArea" contenteditable="true">${plotAreaYds}</td>
                            <td class="bg-blue" style="text-align: right;" id="lblClosingPrice" contenteditable="true">${fmt(closingRate)}</td>
                            <td class="bg-blue" style="text-align: right; font-weight: 700;" id="lblDiscount" contenteditable="true">${fmt(initialDiscountPerSqYd)}</td>
                            <td class="bg-yellow-highlight" style="text-align: right;" id="lblTotalAmount" contenteditable="true">${fmt(grandTotalAmount)}</td>
                        </tr>
                    </tbody>
                </table>

                <!-- Payment Structure Table -->
                <div class="section-header-banner" style="margin-top: 10px;" contenteditable="true">Payment Structure</div>
                <table class="q-table">
                    <thead>
                        <tr>
                            <th style="width: 30%;" contenteditable="true">Payment Mode</th>
                            <th style="width: 25%; text-align: center;" contenteditable="true">Total sq.yd</th>
                            <th style="width: 25%; text-align: right;" contenteditable="true">Per sq.yd.</th>
                            <th style="width: 20%; text-align: right;" contenteditable="true">Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td class="bg-blue"><strong contenteditable="true">By A/C Transfer</strong></td>
                            <td style="text-align: center;" class="bg-blue" id="lblBankSqYd" contenteditable="true">${plotAreaYds}</td>
                            <td class="bg-blue" style="text-align: right;" id="lblBankRate" contenteditable="true">₹ 3,000</td>
                            <td style="text-align: right;" class="bg-blue" id="lblBankTotal" contenteditable="true">${fmt(initialBankTotal)}</td>
                        </tr>
                        <tr>
                            <td class="bg-blue"><strong contenteditable="true">By Cash</strong></td>
                            <td style="text-align: center;" class="bg-blue" id="lblCashSqYd" contenteditable="true">${plotAreaYds}</td>
                            <td class="bg-blue" style="text-align: right;" id="lblCashRate" contenteditable="true">${fmt(initialCashRate)}</td>
                            <td style="text-align: right;" class="bg-blue" id="lblCashTotal" contenteditable="true">${fmt(initialCashTotal)}</td>
                        </tr>
                        <tr class="bg-yellow-highlight">
                            <td colspan="3" style="text-align: right; font-weight: 800;" contenteditable="true">Total</td>
                            <td style="text-align: right;" id="lblStructTotal" contenteditable="true">${fmt(grandTotalAmount)}</td>
                        </tr>
                    </tbody>
                </table>

                <!-- Payment Schedule Table -->
                <div class="section-header-banner" style="margin-top: 10px; display: flex; align-items: center; justify-content: center; position: relative;" contenteditable="true">
                    <span>Payment Schedule</span>
                    <button id="btnAddScheduleRow" contenteditable="false" class="no-print" title="Add New Payment Schedule Row" style="position: absolute; right: 8px; top: 50%; transform: translateY(-50%); background: #0f172a; color: #ffffff; border: none; font-size: 11px; font-weight: 800; padding: 2px 10px; border-radius: 4px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; box-shadow: 0 2px 6px rgba(0,0,0,0.15);">
                        <i class="fa-solid fa-plus"></i> Add Row
                    </button>
                </div>
                <table class="q-table">
                    <thead>
                        <tr>
                            <th style="width: 20%;" contenteditable="true">Date</th>
                            <th style="width: 40%;" contenteditable="true">Particulars</th>
                            <th style="width: 20%; text-align: center;" contenteditable="true">Percentage (%)</th>
                            <th style="width: 20%; text-align: right;" contenteditable="true">Amount</th>
                        </tr>
                    </thead>
                    <tbody id="bodyPaymentSchedule">
                        <tr>
                            <td class="bg-blue" contenteditable="true"></td>
                            <td class="bg-blue" contenteditable="true"></td>
                            <td style="text-align: center;" id="lblPct1" class="bg-blue" contenteditable="true"></td>
                            <td style="text-align: right;" id="lblAmt1" class="bg-blue" contenteditable="true"></td>
                        </tr>
                        <tr>
                            <td class="bg-blue" contenteditable="true"></td>
                            <td class="bg-blue" contenteditable="true"></td>
                            <td style="text-align: center;" id="lblPct2" class="bg-blue" contenteditable="true"></td>
                            <td style="text-align: right;" id="lblAmt2" class="bg-blue" contenteditable="true"></td>
                        </tr>
                        <tr>
                            <td class="bg-blue" contenteditable="true"></td>
                            <td class="bg-blue" contenteditable="true"></td>
                            <td style="text-align: center;" id="lblPct3" class="bg-blue" contenteditable="true"></td>
                            <td style="text-align: right;" id="lblAmt3" class="bg-blue" contenteditable="true"></td>
                        </tr>
                        <tr id="rowScheduleTotal" class="bg-yellow-highlight">
                            <td colspan="3" style="text-align: right; font-weight: 800;" contenteditable="true">TOTAL</td>
                            <td style="text-align: right;" id="lblScheduleTotal" contenteditable="true">${fmt(grandTotalAmount)}</td>
                        </tr>
                    </tbody>
                </table>

                <!-- Corpus Fund Table -->
                <table class="q-table" style="margin-top: 10px;">
                    <tbody>
                        <tr>
                            <td style="width: 45%; font-weight: 700;" contenteditable="true">Corpus Fund (Not Included in Plot Cost)</td>
                            <td style="width: 25%; text-align: center;" id="lblCorpusRate" contenteditable="true">₹ 200</td>
                            <td style="width: 30%; text-align: right;" id="lblCorpusTotal" contenteditable="true">${fmt(plotAreaYds * 200)}</td>
                        </tr>
                    </tbody>
                </table>

                <!-- Standard Notes -->
                <div class="notes-block" style="margin-top: 10px;">
                    <div class="notes-title" contenteditable="true">NOTE 1 : CORPUS FUND 200/- Rs Per SQ Yd ( Not Included In Plot Cost )</div>
                    <div class="notes-title" contenteditable="true">NOTE 2 : Documentation Charges 5,000 and Registration Charges - 7.6% on Sale Deed Value, these charges are not included in the Price Quotation</div>
                    <div class="notes-title" contenteditable="true">NOTE 3: Please note that canceling your plot booking after 15 days will result in a cancellation charge of Rs. 50,000.</div>
                </div>

                <!-- Registration Charges Table (25% Size Reduction) -->
                <table class="q-table reg-table" style="margin-top: 10px;">
                    <tbody>
                        <tr>
                            <td style="width: 65%;" class="red-heading" contenteditable="true">REGISTRATION CHARGES: 7.5% ON TOTAL BANK AMOUNT</td>
                            <td style="width: 35%; text-align: right; font-weight: 700;" id="lblReg75" contenteditable="true">${fmt(initialReg75)}</td>
                        </tr>
                        <tr>
                            <td contenteditable="true">USER CHARGES</td>
                            <td style="text-align: right; font-weight: 700;" contenteditable="true">1000</td>
                        </tr>
                        <tr>
                            <td contenteditable="true">STAMP</td>
                            <td style="text-align: right; font-weight: 700;" contenteditable="true">100</td>
                        </tr>
                        <tr>
                            <td contenteditable="true">HARITHA HARAM</td>
                            <td style="text-align: right; font-weight: 700;" contenteditable="true">50</td>
                        </tr>
                        <tr>
                            <td contenteditable="true">DOCUMENTATION CHARGES</td>
                            <td style="text-align: right; font-weight: 700;" contenteditable="true">5000</td>
                        </tr>
                        <tr>
                            <td contenteditable="true">MUTATION 0.1%</td>
                            <td style="text-align: right; font-weight: 700;" id="lblMutation" contenteditable="true">${initialMutation.toLocaleString('en-IN')}</td>
                        </tr>
                        <tr class="bg-yellow-highlight">
                            <td style="font-weight: 800;" contenteditable="true">TOTAL REGISTRATION CHARGES</td>
                            <td style="text-align: right;" id="lblRegTotal" contenteditable="true">${fmt(initialRegTotal)}</td>
                        </tr>
                    </tbody>
                </table>

                <div class="sig-row">
                    <div contenteditable="true">CUSTOMER SIGN :</div>
                    <div contenteditable="true">AUTHORISED SIGN :</div>
                </div>
            </div>

            <!-- Print / Save as PDF Button placed at the DOWN of the page -->
            <div class="no-print" style="text-align: center; margin-top: 30px; margin-bottom: 40px;">
                <button class="btn-print-quote" onclick="window.print()"><i class="fa-solid fa-print"></i> Print / Save Official Price Quote PDF</button>
            </div>

            <script>
                function attachLiveRecalculation() {
                    function parseNum(str) {
                        if (!str) return 0;
                        const cleaned = str.replace(/[^0-9.]/g, '');
                        return parseFloat(cleaned) || 0;
                    }

                    function fmt(val) {
                        return '₹ ' + Math.round(val).toLocaleString('en-IN');
                    }

                    function updateCalculations(event) {
                        const active = event?.target || null;
                        const areaEl = document.getElementById('lblPlotArea');
                        const topAreaEl = document.getElementById('lblTopPlotArea');
                        const perSqYdEl = document.getElementById('lblPerSqYd');
                        const originalTotalCostEl = document.getElementById('lblOriginalTotalCost');
                        const closingPriceEl = document.getElementById('lblClosingPrice');
                        const discountEl = document.getElementById('lblDiscount');
                        const bankRateEl = document.getElementById('lblBankRate');
                        const cashRateEl = document.getElementById('lblCashRate');

                        const eastRateEl = document.getElementById('lblEastRate');
                        const cornerRateEl = document.getElementById('lblCornerRate');
                        const mortgageRateEl = document.getElementById('lblMortgageRate');
                        const bankLoanRateEl = document.getElementById('lblBankLoanRate');
                        const corpusRateEl = document.getElementById('lblCorpusRate');

                        let plotArea = parseNum(areaEl ? areaEl.innerText : '200');
                        if (active === topAreaEl && topAreaEl) {
                            plotArea = parseNum(topAreaEl.innerText);
                            if (areaEl) areaEl.innerText = String(plotArea);
                        } else if (active === areaEl && topAreaEl) {
                            topAreaEl.innerText = String(plotArea);
                        }
                        let basePerSqYdRate = parseNum(perSqYdEl ? perSqYdEl.innerText : '15499');

                        // If user edits Original Total Price directly, update Per Sq.Yd Rate
                        if (active === originalTotalCostEl) {
                            const typedOriginalCost = parseNum(originalTotalCostEl.innerText);
                            basePerSqYdRate = plotArea > 0 ? Math.round(typedOriginalCost / plotArea) : 0;
                            if (perSqYdEl) perSqYdEl.innerText = fmt(basePerSqYdRate);
                        }

                        let baseClosingPrice = parseNum(closingPriceEl ? closingPriceEl.innerText : String(basePerSqYdRate));
                        const bankRate = parseNum(bankRateEl ? bankRateEl.innerText : '3000');

                        const stdEastRate = ${isEast ? 200 : 0};
                        const stdCornerRate = ${isCorner ? 500 : 0};
                        const stdMortgageRate = ${isMortgage ? 300 : 0};

                        const eastRate = parseNum(eastRateEl ? eastRateEl.innerText : '0');
                        const cornerRate = parseNum(cornerRateEl ? cornerRateEl.innerText : '0');
                        const mortgageRate = parseNum(mortgageRateEl ? mortgageRateEl.innerText : '0');
                        const bankLoanRate = parseNum(bankLoanRateEl ? bankLoanRateEl.innerText : '0');
                        const corpusRate = parseNum(corpusRateEl ? corpusRateEl.innerText : '200');

                        // Standard List Price Rate (Base Rate + Standard Add-ons)
                        const stdFullListRate = basePerSqYdRate + stdEastRate + stdCornerRate + stdMortgageRate;
                        const stdFullListTotal = Math.round(plotArea * stdFullListRate);

                        // Net buyer closing rate including any remaining add-ons
                        let netClosingRate = baseClosingPrice + eastRate + cornerRate + mortgageRate + bankLoanRate;

                        // If user edits Discount directly, calculate baseClosingPrice from stdFullListRate - Discount
                        if (active === discountEl) {
                            const typedDiscount = parseNum(discountEl.innerText);
                            netClosingRate = Math.max(0, stdFullListRate - typedDiscount + (plotArea > 0 ? ${spotDiscount} / plotArea : 0));
                            baseClosingPrice = Math.max(0, netClosingRate - (eastRate + cornerRate + mortgageRate + bankLoanRate));
                            if (closingPriceEl) closingPriceEl.innerText = fmt(baseClosingPrice);
                        }

                        // If user edits By Cash Rate directly in Payment Structure, update base Closing Price
                        if (active === cashRateEl) {
                            const typedCashRate = parseNum(cashRateEl.innerText);
                            baseClosingPrice = Math.max(0, (typedCashRate + bankRate) - (eastRate + cornerRate + mortgageRate + bankLoanRate));
                            netClosingRate = baseClosingPrice + eastRate + cornerRate + mortgageRate + bankLoanRate;
                            if (closingPriceEl) closingPriceEl.innerText = fmt(baseClosingPrice);
                        }

                        // Original Total Price based on original Per Sq.Yd Rate and Plot Area
                        const originalTotalCost = Math.round(plotArea * basePerSqYdRate);
                        if (originalTotalCostEl && originalTotalCostEl !== active) {
                            originalTotalCostEl.innerText = fmt(originalTotalCost);
                        }

                        // TOTAL PLOT VALUE (WITH ADD-ONS) in Extras section updates dynamically from current add-on rates
                        const currentExtrasValueRate = basePerSqYdRate + eastRate + cornerRate + mortgageRate + bankLoanRate;
                        const currentExtrasValueTotal = Math.round(plotArea * currentExtrasValueRate);

                        const totalValueRateEl = document.getElementById('lblTotalValueRate');
                        if (totalValueRateEl && totalValueRateEl !== active) totalValueRateEl.innerText = fmt(currentExtrasValueRate);

                        const totalValueTotalEl = document.getElementById('lblTotalValueTotal');
                        if (totalValueTotalEl && totalValueTotalEl !== active) totalValueTotalEl.innerText = fmt(currentExtrasValueTotal);

                        // Calculate Discount per sq.yd (stdFullListRate - netClosingRate) - Includes any zeroed/removed add-ons!
                        const discountPerSqYd = Math.max(0, stdFullListRate - netClosingRate + (plotArea > 0 ? ${spotDiscount} / plotArea : 0));
                        if (discountEl && discountEl !== active) {
                            discountEl.innerText = fmt(discountPerSqYd);
                        }

                        // Grand Total Amount after discount in Price Quotation section
                        const grandTotalAmount = Math.max(0, Math.round(plotArea * netClosingRate) - ${spotDiscount});
                        const totalAmtEl = document.getElementById('lblTotalAmount');
                        if (totalAmtEl && totalAmtEl !== active) totalAmtEl.innerText = fmt(grandTotalAmount);

                        // Update Extras totals
                        const eastTotalEl = document.getElementById('lblEastTotal');
                        if (eastTotalEl && eastTotalEl !== active) eastTotalEl.innerText = fmt(Math.round(plotArea * eastRate));

                        const cornerTotalEl = document.getElementById('lblCornerTotal');
                        if (cornerTotalEl && cornerTotalEl !== active) cornerTotalEl.innerText = fmt(Math.round(plotArea * cornerRate));

                        const mortgageTotalEl = document.getElementById('lblMortgageTotal');
                        if (mortgageTotalEl && mortgageTotalEl !== active) mortgageTotalEl.innerText = fmt(Math.round(plotArea * mortgageRate));

                        const bankLoanTotalEl = document.getElementById('lblBankLoanTotal');
                        if (bankLoanTotalEl && bankLoanTotalEl !== active) bankLoanTotalEl.innerText = fmt(Math.round(plotArea * bankLoanRate));

                        // Update Corpus Fund total (not added into plot total value)
                        const corpusTotalEl = document.getElementById('lblCorpusTotal');
                        if (corpusTotalEl && corpusTotalEl !== active) corpusTotalEl.innerText = fmt(Math.round(plotArea * corpusRate));

                        // Update Payment Structure (Bank + Cash) based on Grand Total Amount after discount
                        const bankTotal = Math.round(plotArea * bankRate);
                        const cashRate = Math.max(0, baseClosingPrice - bankRate + eastRate + cornerRate + mortgageRate + bankLoanRate);
                        const cashTotal = Math.max(0, grandTotalAmount - bankTotal);

                        const bookingAmt = 100000;
                        const amt1 = Math.round(grandTotalAmount * 0.25);
                        const amt2 = Math.max(0, grandTotalAmount - bookingAmt - amt1);

                        const bankSqYdEl = document.getElementById('lblBankSqYd');
                        if (bankSqYdEl && bankSqYdEl !== active) bankSqYdEl.innerText = plotArea;

                        const cashSqYdEl = document.getElementById('lblCashSqYd');
                        if (cashSqYdEl && cashSqYdEl !== active) cashSqYdEl.innerText = plotArea;

                        const bankTotalEl = document.getElementById('lblBankTotal');
                        if (bankTotalEl && bankTotalEl !== active) bankTotalEl.innerText = fmt(bankTotal);

                        if (cashRateEl && cashRateEl !== active) cashRateEl.innerText = fmt(cashRate);

                        const cashTotalEl = document.getElementById('lblCashTotal');
                        if (cashTotalEl && cashTotalEl !== active) cashTotalEl.innerText = fmt(cashTotal);

                        const structTotalEl = document.getElementById('lblStructTotal');
                        if (structTotalEl && structTotalEl !== active) structTotalEl.innerText = fmt(grandTotalAmount);

                    const reg75=Math.round(bankTotal*.075);
                    const mutation=Math.max(800,Math.round(bankTotal*.001));
                    document.getElementById('lblReg75').innerText=fmt(reg75);
                    document.getElementById('lblMutation').innerText=mutation.toLocaleString('en-IN');
                    document.getElementById('lblRegTotal').innerText=fmt(reg75+1000+100+50+5000+mutation);
                    updateScheduleRows(grandTotalAmount, active);

                    const scheduleTotalEl = document.getElementById('lblScheduleTotal');
                    if (scheduleTotalEl && scheduleTotalEl !== active) scheduleTotalEl.innerText = fmt(grandTotalAmount);
                }

                let scheduleRowCount = 3;

                function bindScheduleCell(pctEl, amtEl) {
                    if (!pctEl || !amtEl) return;
                    [pctEl, amtEl].forEach(el => {
                        el.addEventListener('input', updateCalculations);
                        el.addEventListener('blur', function() {
                            if (el === pctEl) {
                                const raw = pctEl.innerText.replace(/[^0-9.]/g, '');
                                if (raw !== '') {
                                    const num = parseFloat(raw);
                                    if (!isNaN(num)) pctEl.innerText = (num % 1 === 0 ? num.toFixed(0) : num.toFixed(1)) + '%';
                                }
                            } else if (el === amtEl) {
                                const val = parseNum(amtEl.innerText);
                                if (val > 0) amtEl.innerText = fmt(val);
                            }
                            updateCalculations();
                        });
                    });
                }

                // Update Payment Schedule Live Percentage & Amount Calculation across all rows
                function updateScheduleRows(grandTotalAmount, active) {
                    for (let idx = 1; idx <= scheduleRowCount; idx++) {
                        const pctEl = document.getElementById('lblPct' + idx);
                        const amtEl = document.getElementById('lblAmt' + idx);

                        if (pctEl && amtEl) {
                            if (active === pctEl) {
                                const rawPctStr = pctEl.innerText.replace(/[^0-9.]/g, '');
                                if (rawPctStr !== '') {
                                    const pctVal = parseFloat(rawPctStr);
                                    if (!isNaN(pctVal) && grandTotalAmount > 0) {
                                        const calcAmt = Math.round(grandTotalAmount * (pctVal / 100));
                                        amtEl.innerText = fmt(calcAmt);
                                    }
                                } else {
                                    amtEl.innerText = '';
                                }
                            } else if (active === amtEl) {
                                const rawAmtStr = amtEl.innerText.replace(/[^0-9.]/g, '');
                                if (rawAmtStr !== '') {
                                    const amtVal = parseFloat(rawAmtStr);
                                    if (!isNaN(amtVal) && grandTotalAmount > 0) {
                                        const calcPct = (amtVal / grandTotalAmount) * 100;
                                        const pctFormatted = (calcPct % 1 === 0 ? calcPct.toFixed(0) : calcPct.toFixed(1)) + '%';
                                        pctEl.innerText = pctFormatted;
                                    }
                                } else {
                                    pctEl.innerText = '';
                                }
                            } else if (pctEl.innerText.trim() !== '') {
                                const rawPctStr = pctEl.innerText.replace(/[^0-9.]/g, '');
                                if (rawPctStr !== '') {
                                    const pctVal = parseFloat(rawPctStr);
                                    if (!isNaN(pctVal) && grandTotalAmount > 0) {
                                        const calcAmt = Math.round(grandTotalAmount * (pctVal / 100));
                                        amtEl.innerText = fmt(calcAmt);
                                    }
                                }
                            }
                        }
                    }
                }

                // Registration listeners for initial elements
                ['lblPlotArea', 'lblTopPlotArea', 'lblClosingPrice', 'lblPerSqYd', 'lblOriginalTotalCost', 'lblDiscount', 'lblBankRate', 'lblCashRate', 'lblEastRate', 'lblCornerRate', 'lblMortgageRate', 'lblBankLoanRate', 'lblCorpusRate'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) {
                        el.addEventListener('input', updateCalculations);
                        el.addEventListener('blur', function() {
                            const val = parseNum(el.innerText);
                            if (val > 0) el.innerText = (id === 'lblPlotArea' || id === 'lblTopPlotArea') ? String(val) : fmt(val);
                            updateCalculations();
                        });
                    }
                });

                // Bind initial 3 rows of Payment Schedule
                for (let idx = 1; idx <= 3; idx++) {
                    bindScheduleCell(document.getElementById('lblPct' + idx), document.getElementById('lblAmt' + idx));
                }

                // Add Row button handler
                const btnAddRow = document.getElementById('btnAddScheduleRow');
                if (btnAddRow) {
                    btnAddRow.addEventListener('click', function(e) {
                        e.preventDefault();
                        e.stopPropagation();
                        scheduleRowCount++;
                        const newPctId = 'lblPct' + scheduleRowCount;
                        const newAmtId = 'lblAmt' + scheduleRowCount;

                        const tr = document.createElement('tr');
                        tr.innerHTML = \`
                            <td class="bg-blue" contenteditable="true"></td>
                            <td class="bg-blue" contenteditable="true"></td>
                            <td style="text-align: center;" id="\${newPctId}" class="bg-blue" contenteditable="true"></td>
                            <td style="text-align: right;" id="\${newAmtId}" class="bg-blue" contenteditable="true"></td>
                        \`;

                        const totalRow = document.getElementById('rowScheduleTotal');
                        if (totalRow && totalRow.parentNode) {
                            totalRow.parentNode.insertBefore(tr, totalRow);
                            const newPctEl = document.getElementById(newPctId);
                            const newAmtEl = document.getElementById(newAmtId);
                            bindScheduleCell(newPctEl, newAmtEl);
                            const firstTd = tr.querySelector('td');
                            if (firstTd) firstTd.focus();
                        }
                    });
                }
            }
                attachLiveRecalculation();
            </script>
        </body>
        </html>
    `;
    showDocumentPreview(quoteHtml, "Price quote — Plot #" + plotNo);
}

// ----------------------------------------------------
// Director Mode: One-Click Digital Allotment Certificate
// ----------------------------------------------------
function exportDigitalAllotment(plotNo, customTerms) {
    const item = plotData.find(p => String(p.plot_no) === String(plotNo)) || {
        plot_no: plotNo,
        plot_size: '200',
        facing: 'East',
        plot_status: 'AVAILABLE',
        customer_name: ''
    };

    const plotAreaYds = parseFloat(String(item.plot_size || '').replace(/[^0-9.]/g, '')) || 200;
    const facingStr = item.facing || 'EAST';
    const customerName = item.customer_name || 'Valued Buyer';
    const projectMeta = projectMetadata[currentProject] || { title: currentProject === 'avatar1' ? "Aspirealty AVATAR 1" : "Aspirealty AVATAR 2" };
    const defaultBaseRate = (currentProject === 'avatar1') ? 14499 : 15499;

    const ratePerYd = customTerms && customTerms.netRate ? customTerms.netRate : defaultBaseRate;
    const totalAmount = customTerms && customTerms.totalAmount ? customTerms.totalAmount : Math.round(plotAreaYds * ratePerYd);
    
    const today = new Date();
    const todayStr = today.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    const certNo = `ASP-ALT-${plotNo}-${Date.now().toString().slice(-6)}`;
    const fmt = (v) => '₹ ' + Math.round(v).toLocaleString('en-IN');

    const bookingAmt = 100000;
    const amt15 = Math.round(totalAmount * 0.25);
    const amt45 = Math.max(0, totalAmount - bookingAmt - amt15);

    const qrData = encodeURIComponent(`ASPIREALTY OFFICIAL ALLOTMENT CERTIFICATE\nCert No: ${certNo}\nProject: ${projectMeta.title}\nPlot No: ${plotNo}\nPlot Area: ${plotAreaYds} Sq.Yds\nClient: ${customerName}\nTotal Value: ${fmt(totalAmount)}\nDirector Verified & Approved`);
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${qrData}`;

    const shareText = encodeURIComponent(`*ASPIREALTY INFRA DEVELOPERS*\nOfficial Provisional Plot Allotment Certificate\n\n📌 *Project*: ${projectMeta.title}\n🏡 *Plot No*: ${plotNo}\n📐 *Area*: ${plotAreaYds} Sq. Yards (${facingStr} Facing)\n👤 *Client*: ${customerName}\n💰 *Agreed Deal Value*: ${fmt(totalAmount)}\n📜 *Certificate No*: ${certNo}\n\nVerified and digitally authorized by Director.`);
    const whatsappUrl = `https://wa.me/?text=${shareText}`;
    const mailtoUrl = `mailto:?subject=${encodeURIComponent(`Provisional Plot Allotment Certificate - Plot #${plotNo}`)}&body=${shareText}`;

    const certificateHtml = `
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <title>Digital Allotment Certificate - Plot #${plotNo} - ${projectMeta.title}</title>
            <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
            <style>
                @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&family=Great+Vibes&display=swap');
                * { box-sizing: border-box; margin: 0; padding: 0; }
                body { font-family: 'Plus Jakarta Sans', sans-serif; background: #0f172a; color: #334155; padding: 30px 15px; }
                .cert-container { max-width: 800px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 8px solid #0f2942; padding: 40px; box-shadow: 0 25px 60px rgba(0,0,0,0.5); position: relative; overflow: hidden; }
                .cert-container::before { content: ''; position: absolute; top: 0; left: 0; right: 0; height: 10px; background: linear-gradient(90deg, #d97706, #facc15, #0284c7, #10b981); }
                .cert-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 20px; margin-bottom: 25px; }
                .brand-title { font-size: 24px; font-weight: 800; color: #0f2942; letter-spacing: -0.5px; }
                .brand-sub { font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; margin-top: 4px; }
                .cert-badge { background: #fef3c7; border: 1px solid #f59e0b; color: #b45309; padding: 6px 14px; border-radius: 20px; font-weight: 800; font-size: 12px; display: inline-flex; align-items: center; gap: 6px; }
                .cert-title-block { text-align: center; margin-bottom: 30px; }
                .cert-title-block h1 { font-size: 26px; font-weight: 800; color: #0f2942; text-transform: uppercase; letter-spacing: 1px; }
                .cert-title-block p { font-size: 13px; color: #64748b; margin-top: 6px; }
                .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 25px; background: #f8fafc; padding: 20px; border-radius: 12px; border: 1px solid #e2e8f0; }
                .info-item { display: flex; flex-direction: column; gap: 4px; }
                .info-label { font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; }
                .info-val { font-size: 15px; font-weight: 800; color: #0f2942; }
                .highlight-val { color: #0284c7; }
                .table-title { font-size: 14px; font-weight: 800; color: #0f2942; margin-bottom: 10px; text-transform: uppercase; }
                table.cert-table { width: 100%; border-collapse: collapse; margin-bottom: 25px; font-size: 13px; }
                table.cert-table th, table.cert-table td { padding: 12px 14px; border: 1px solid #cbd5e1; text-align: left; }
                table.cert-table th { background: #0f2942; color: #ffffff; font-weight: 700; font-size: 12px; text-transform: uppercase; }
                .sig-footer { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 35px; padding-top: 20px; border-top: 2px dashed #cbd5e1; }
                .qr-box { text-align: center; }
                .qr-box img { width: 90px; height: 90px; border-radius: 8px; border: 1px solid #cbd5e1; padding: 4px; }
                .signature-box { text-align: right; }
                .sig-font { font-family: 'Great Vibes', cursive; font-size: 32px; color: #0f2942; margin-bottom: -4px; }
                .director-stamp { display: inline-flex; align-items: center; gap: 6px; background: #ecfdf5; border: 1.5px solid #10b981; color: #047857; font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 20px; margin-top: 6px; }
                .actions-bar { margin-top: 30px; text-align: center; display: flex; justify-content: center; gap: 12px; }
                .btn-act { padding: 12px 24px; border-radius: 10px; border: none; font-weight: 800; font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; color: #fff; text-decoration: none; transition: transform 0.2s; }
                .btn-act:hover { transform: translateY(-2px); }
                .btn-print { background: #0284c7; }
                .btn-whatsapp { background: #25d366; }
                .btn-email { background: #6366f1; }
                @media print {
                    .actions-bar { display: none !important; }
                    body { background: #fff; padding: 0; }
                    .cert-container { border: none; box-shadow: none; padding: 20px; }
                }
            </style>
        </head>
        <body>
            <div class="cert-container">
                <div class="cert-header">
                    <div>
                        <div class="brand-title"><i class="fa-solid fa-building-columns" style="color: #0284c7;"></i> ASPIREALTY INFRA DEVELOPERS</div>
                        <div class="brand-sub">Official Provisional Plot Allotment Certificate</div>
                    </div>
                    <div class="cert-badge">
                        <i class="fa-solid fa-shield-halved"></i> DIRECTOR VERIFIED
                    </div>
                </div>

                <div class="cert-title-block">
                    <h1>PROVISIONAL PLOT ALLOTMENT LETTER</h1>
                    <p>Certificate Serial No: <strong>${certNo}</strong> &bull; Date of Allotment: <strong>${todayStr}</strong></p>
                </div>

                <div class="info-grid">
                    <div class="info-item">
                        <span class="info-label">Customer / Allottee Name</span>
                        <span class="info-val highlight-val">${customerName}</span>
                    </div>
                    <div class="info-item">
                        <span class="info-label">Project Name &amp; Phase</span>
                        <span class="info-val">${projectMeta.title}</span>
                    </div>
                    <div class="info-item">
                        <span class="info-label">Allotted Plot Number</span>
                        <span class="info-val highlight-val">Plot #${plotNo}</span>
                    </div>
                    <div class="info-item">
                        <span class="info-label">Plot Area &amp; Facing</span>
                        <span class="info-val">${plotAreaYds} Sq. Yards (${facingStr} Facing)</span>
                    </div>
                </div>

                <div class="table-title">Negotiated Deal &amp; Payment Schedule</div>
                <table class="cert-table">
                    <thead>
                        <tr>
                            <th>Milestone / Particulars</th>
                            <th style="text-align: center;">Timeline</th>
                            <th style="text-align: right;">Amount Payable</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td><strong>Total Negotiated Deal Value</strong></td>
                            <td style="text-align: center;">Agreed Rate: ${fmt(ratePerYd)}/sq.yd</td>
                            <td style="text-align: right; font-weight: 800; color: #0284c7;">${fmt(totalAmount)}</td>
                        </tr>
                        <tr>
                            <td>Booking Advance Received</td>
                            <td style="text-align: center;">Immediate / Spot</td>
                            <td style="text-align: right;">₹ 1,00,000</td>
                        </tr>
                        <tr>
                            <td>15-Day Milestone Payment (25%)</td>
                            <td style="text-align: center;">Within 15 Days</td>
                            <td style="text-align: right;">${fmt(amt15)}</td>
                        </tr>
                        <tr>
                            <td>Final Balance Payment (100%)</td>
                            <td style="text-align: center;">Within 45 Days / Registration</td>
                            <td style="text-align: right;">${fmt(amt45)}</td>
                        </tr>
                    </tbody>
                </table>

                <div style="font-size: 11px; color: #64748b; line-height: 1.5; margin-bottom: 20px; background: #f8fafc; padding: 12px; border-radius: 8px; border-left: 3px solid #0284c7;">
                    <strong>Terms &amp; Conditions:</strong> This provisional allotment is issued subject to receipt of scheduled payment milestones. Registration charges and extra corpus fund (₹200/sq.yd) are payable separately at the time of sale deed execution as per government tariffs.
                </div>

                <div class="sig-footer">
                    <div class="qr-box">
                        <img src="${qrUrl}" alt="QR Verification Code">
                        <div style="font-size: 10px; font-weight: 700; color: #64748b; margin-top: 4px;">SCAN TO VERIFY CERTIFICATE</div>
                    </div>
                    <div class="signature-box">
                        <div class="sig-font">Aspirealty Director</div>
                        <div style="font-size: 12px; font-weight: 800; color: #0f2942;">AUTHORIZED DIRECTOR SIGNATURE</div>
                        <div class="director-stamp">
                            <i class="fa-solid fa-certificate"></i> DIGITALLY SEALED &amp; APPROVED
                        </div>
                    </div>
                </div>

                <div class="actions-bar">
                    <button class="btn-act btn-print" onclick="window.print()"><i class="fa-solid fa-print"></i> Print / Save PDF</button>
                    <a href="${whatsappUrl}" target="_blank" class="btn-act btn-whatsapp"><i class="fa-brands fa-whatsapp"></i> Share on WhatsApp</a>
                    <a href="${mailtoUrl}" class="btn-act btn-email"><i class="fa-solid fa-envelope"></i> Send Email</a>
                </div>
            </div>
        </body>
        </html>
    `;
    showDocumentPreview(certificateHtml, "Allotment certificate — Plot #" + plotNo);
}

// ----------------------------------------------------
// Director Mode: Live Deal Closer & Margin Simulator
// ----------------------------------------------------
function openDealSimulator(plotNo) {
    const item = plotData.find(p => String(p.plot_no) === String(plotNo)) || {
        plot_no: plotNo,
        plot_size: '200',
        facing: 'East',
        plot_status: 'AVAILABLE',
        customer_name: ''
    };

    const statusUpper = String(item.plot_status || '').toUpperCase().trim();
    if (statusUpper !== 'AVAILABLE' && statusUpper !== 'RESALE') {
        alert('Live Deal Closer is only available for Available and Resale plots.');
        return;
    }

    const plotAreaYds = parseFloat(String(item.plot_size || '').replace(/[^0-9.]/g, '')) || 200;
    const facingStr = item.facing || 'EAST';
    const facingUpper = facingStr.toUpperCase().trim();

    const isCornerFacing = facingUpper.includes('NORTH-EAST') || facingUpper.includes('NORTH-WEST') || 
                           facingUpper.includes('SOUTH-EAST') || facingUpper.includes('SOUTH-WEST') ||
                           facingUpper.includes('NORTHEAST') || facingUpper.includes('NORTHWEST') || 
                           facingUpper.includes('SOUTHEAST') || facingUpper.includes('SOUTHWEST') ||
                           facingUpper.includes('NE') || facingUpper.includes('NW') || 
                           facingUpper.includes('SE') || facingUpper.includes('SW') ||
                           facingUpper.includes('CORNER');

    const isCorner = (item.is_corner === true) || isCornerFacing || (item.remarks && String(item.remarks).toUpperCase().includes('CORNER'));
    const isEast = (facingUpper === 'EAST' || facingUpper === 'EAST FACING' || (facingUpper.includes('EAST') && !isCorner));
    const isMortgage = (item.plot_status && String(item.plot_status).toUpperCase().includes('MORTGAGE')) || (item.remarks && String(item.remarks).toUpperCase().includes('MORTGAGE')) || (item.is_mortgage === true);

    const defaultBaseRate = (currentProject === 'avatar1') ? 14499 : 15499;
    const eastRate = isEast ? 200 : 0;
    const cornerRate = isCorner ? 500 : 0;
    const mortgageRate = isMortgage ? 300 : 0;
    const standardEffectiveRate = defaultBaseRate + eastRate + cornerRate + mortgageRate;

    const modalBackdrop = document.getElementById('dealSimulatorModalBackdrop');
    const modalBody = document.getElementById('dealSimulatorBody');
    if (!modalBackdrop || !modalBody) return;

    const fmt = (v) => '₹ ' + Math.round(v).toLocaleString('en-IN');

    modalBody.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 14px;">
            <!-- Plot Summary Card -->
            <div style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); padding: 12px 14px; border-radius: 10px; display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                <div>
                    <span style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Target Plot</span>
                    <div style="font-size: 18px; font-weight: 800; color: #facc15;">Plot #${item.plot_no} (${plotAreaYds} Sq.Yds)</div>
                </div>
                <div>
                    <span style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Standard Rate Card</span>
                    <div style="font-size: 15px; font-weight: 700; color: #fff;">${fmt(standardEffectiveRate)} / sq.yd</div>
                </div>
            </div>

            <!-- Controls -->
            <div class="sim-control-group">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <label style="font-size: 12px; font-weight: 700; color: #fff;">Target Negotiated Rate / Sq.yd</label>
                    <span id="simRateDisplay" style="font-size: 16px; font-weight: 800; color: #facc15;">${fmt(standardEffectiveRate)}</span>
                </div>
                <input type="range" id="simRateRange" class="sim-slider" min="10000" max="25000" step="50" value="${standardEffectiveRate}">
            </div>

            <div class="sim-control-group">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <label style="font-size: 12px; font-weight: 700; color: #fff;">Spot Payment Discount (Flat)</label>
                    <span id="simSpotDiscountDisplay" style="font-size: 14px; font-weight: 700; color: #34d399;">₹ 0</span>
                </div>
                <input type="range" id="simSpotDiscountRange" class="sim-slider" min="0" max="200000" step="5000" value="0">
            </div>

            <div class="sim-control-group" style="gap: 10px;">
                <label style="font-size: 11.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Director Special Waivers</label>
                ${isEast ? `
                <label class="sim-toggle-switch">
                    <span>Waive East Facing Premium (₹200/sq.yd)</span>
                    <input type="checkbox" id="simWaiveEast">
                </label>` : ''}
                ${isCorner ? `
                <label class="sim-toggle-switch">
                    <span>Waive Corner Plot Premium (₹500/sq.yd)</span>
                    <input type="checkbox" id="simWaiveCorner">
                </label>` : ''}
                ${isMortgage ? `
                <label class="sim-toggle-switch">
                    <span>Waive Mortgage Plot Charge (₹300/sq.yd)</span>
                    <input type="checkbox" id="simWaiveMortgage">
                </label>` : ''}
            </div>

            <!-- Live Results Banner -->
            <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.9), rgba(30, 41, 59, 0.9)); border: 1px solid rgba(250, 204, 21, 0.3); padding: 14px; border-radius: 12px; display: flex; flex-direction: column; gap: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 12px; font-weight: 700; color: var(--text-secondary);">Final Negotiated Deal Amount</span>
                    <span id="simTotalDealVal" style="font-size: 20px; font-weight: 800; color: #34d399;">${fmt(Math.round(plotAreaYds * standardEffectiveRate))}</span>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 12px; font-weight: 700; color: var(--text-secondary);">Total Buyer Savings</span>
                    <span id="simTotalSavingsVal" style="font-size: 14px; font-weight: 700; color: #60a5fa;">₹ 0</span>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.08);">
                    <span style="font-size: 12px; font-weight: 700; color: var(--text-secondary);">Profitability Status</span>
                    <span id="simMarginBadge" class="margin-badge margin-high"><i class="fa-solid fa-circle-check"></i> High Margin (100%)</span>
                </div>
            </div>

            <!-- Action Buttons -->
            <div style="display: flex; gap: 8px; margin-top: 6px;">
                <button id="btnApplyDealToQuote" class="admin-login-btn" style="flex: 1; background: linear-gradient(135deg, #10b981, #059669); color: #fff; border: none; font-weight: 700; padding: 12px; border-radius: 8px; cursor: pointer;">
                    <i class="fa-solid fa-file-invoice-dollar"></i> Export Quote Sheet
                </button>
            </div>
        </div>
    `;

    modalBackdrop.classList.add('show');

    const rateRange = document.getElementById('simRateRange');
    const spotRange = document.getElementById('simSpotDiscountRange');
    const waiveEast = document.getElementById('simWaiveEast');
    const waiveCorner = document.getElementById('simWaiveCorner');
    const waiveMortgage = document.getElementById('simWaiveMortgage');

    function updateSimCalculations() {
        let currentRate = parseFloat(rateRange.value) || standardEffectiveRate;
        const spotDisc = parseFloat(spotRange.value) || 0;

        const isEastWaived = waiveEast ? waiveEast.checked : false;
        const isCornerWaived = waiveCorner ? waiveCorner.checked : false;
        const isMortgageWaived = waiveMortgage ? waiveMortgage.checked : false;

        if (isEastWaived) currentRate = Math.max(0, currentRate - 200);
        if (isCornerWaived) currentRate = Math.max(0, currentRate - 500);
        if (isMortgageWaived) currentRate = Math.max(0, currentRate - 300);

        document.getElementById('simRateDisplay').textContent = fmt(currentRate);
        document.getElementById('simSpotDiscountDisplay').textContent = fmt(spotDisc);

        const totalDealAmount = Math.max(0, Math.round((plotAreaYds * currentRate) - spotDisc));
        const standardTotalAmount = Math.round(plotAreaYds * standardEffectiveRate);
        const totalSavings = Math.max(0, standardTotalAmount - totalDealAmount);

        document.getElementById('simTotalDealVal').textContent = fmt(totalDealAmount);
        document.getElementById('simTotalSavingsVal').textContent = fmt(totalSavings);

        const marginPct = Math.round((totalDealAmount / standardTotalAmount) * 100);
        const marginBadge = document.getElementById('simMarginBadge');
        if (marginBadge) {
            if (marginPct >= 90) {
                marginBadge.className = 'margin-badge margin-high';
                marginBadge.innerHTML = `<i class="fa-solid fa-circle-check"></i> High Margin (${marginPct}%)`;
            } else if (marginPct >= 78) {
                marginBadge.className = 'margin-badge margin-mod';
                marginBadge.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Moderate Margin (${marginPct}%)`;
            } else {
                marginBadge.className = 'margin-badge margin-low';
                marginBadge.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> Tight Margin (${marginPct}%)`;
            }
        }

        return {
            netRate: currentRate,
            spotDiscount: spotDisc,
            totalAmount: totalDealAmount,
            waiveEast: isEastWaived,
            waiveCorner: isCornerWaived,
            waiveMortgage: isMortgageWaived
        };
    }

    [rateRange, spotRange, waiveEast, waiveCorner, waiveMortgage].forEach(el => {
        if (el) el.addEventListener('input', updateSimCalculations);
    });

    document.getElementById('btnApplyDealToQuote').addEventListener('click', () => {
        const terms = updateSimCalculations();
        modalBackdrop.classList.remove('show');
        exportPriceQuote(plotNo, terms);
    });
}

function highlightSelectedPlot(plotNo) {
    document.body.classList.toggle('plot-details-open',plotNo!=null);
    document.querySelectorAll('.plot-dot,svg [data-plot],.leaflet-plot-marker').forEach(element=>{
        const selected=plotNo!=null&&String(element.dataset.plotNo||element.dataset.plot)===String(plotNo);
        element.classList.toggle('selected-plot-location',selected);
        if(element.classList.contains('plot-dot'))element.setAttribute('aria-pressed',String(selected));
    });
    window.highlight3DPlotLocation?.(plotNo);
}
function openPlotModal(plotNo) {
    if (isAvatar3ClubhousePlot(plotNo)) return;
    highlightSelectedPlot(plotNo);
    selectedVisitPlot = {project:currentProject,plotNo:String(plotNo)};
    const item = plotData.find(p => String(p.plot_no) === String(plotNo)) || {
        plot_no: plotNo,
        plot_size: 'N/A',
        facing: 'N/A',
        plot_status: 'AVAILABLE',
        dim_north: 'N/A',
        dim_south: 'N/A',
        dim_east: 'N/A',
        dim_west: 'N/A',
        customer_name: '',
        customer_phone: '',
        customer_email: '',
        lead_source: '',
        pipeline_stage: '',
        crm_notes: []
    };
    
    const color = getStatusColor(item.plot_status);
    
    let conflictWarningHtml = '';
    let editButtonHtml = '';
    const isLockedByOther = isAdminLoggedIn && simulatedLocks[plotNo];
    
    if (isLockedByOther) {
        conflictWarningHtml = `
            <div style="background: rgba(239, 68, 68, 0.15); border: 1px solid #ef4444; border-radius: 8px; padding: 10px; margin-bottom: 12px; font-size: 11px; color: #fca5a5; display: flex; align-items: flex-start; gap: 8px; line-height: 1.4;">
                <i class="fa-solid fa-triangle-exclamation" style="margin-top: 2px; font-size: 14px; color: #f87171;"></i>
                <div>
                    <span style="font-weight: 700; color: #f87171;">Agent Lock Active!</span><br>
                    Agent <strong>${simulatedLocks[plotNo].agent}</strong> is currently editing this plot details (session active ${simulatedLocks[plotNo].timeAgo}m ago). Editing is disabled to prevent data overwriting.
                </div>
            </div>
        `;
    }
    
    let adminCrmHtml = '';
    if (isAdminLoggedIn) {
        adminCrmHtml = `
            <div class="crm-details-section" style="margin-top: 15px; border-top: 1px dashed rgba(255,255,255,0.15); padding-top: 12px; text-align: left; display: flex; flex-direction: column; gap: 8px;">
                <div style="font-weight: 700; color: var(--accent); font-size: 13px; display: flex; align-items: center; gap: 6px; margin-bottom: 4px;">
                    <i class="fa-solid fa-address-card"></i> CRM & Lead Details
                </div>

                <div class="detail-row" style="padding-bottom: 4px; border-bottom: 1px solid rgba(255,255,255,0.03);">
                    <span class="detail-label" style="font-size: 11px;">Phone</span>
                    <span class="detail-val" style="font-size: 12px; font-weight: 600;">${item.customer_phone || 'N/A'}</span>
                </div>
                <div class="detail-row" style="padding-bottom: 4px; border-bottom: 1px solid rgba(255,255,255,0.03);">
                    <span class="detail-label" style="font-size: 11px;">Email</span>
                    <span class="detail-val" style="font-size: 12px; font-weight: 600;">${item.customer_email || 'N/A'}</span>
                </div>
                <div class="detail-row" style="padding-bottom: 4px; border-bottom: 1px solid rgba(255,255,255,0.03);">
                    <span class="detail-label" style="font-size: 11px;">Lead Source</span>
                    <span class="detail-val" style="font-size: 12px; font-weight: 600;">${item.lead_source || 'N/A'}</span>
                </div>
                <div style="margin-top: 6px; display: flex; flex-direction: column; gap: 4px;">
                    <div style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Recent Notes Log:</div>
                    <div style="background: rgba(0,0,0,0.25); padding: 8px; border-radius: 8px; font-size: 11px; max-height: 120px; overflow-y: auto; color: var(--text-secondary); line-height: 1.4; border: 1px solid var(--border-color);">
                        ${formatNotesList(item.crm_notes)}
                    </div>
                </div>
            </div>
        `;
        if (isLockedByOther) {
            editButtonHtml = `
                <button class="admin-login-btn" id="editPlotBtn" disabled style="background: rgba(255,255,255,0.05); color: var(--text-secondary); border: 1px solid var(--border-color); font-weight: 700; width: 100%; margin-top: 15px; cursor: not-allowed; border-radius: 8px; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 12px; font-size: 14px; opacity: 0.6;">
                    <i class="fa-solid fa-lock"></i> Edit Locked (Agent Active)
                </button>
            `;
        } else {
            editButtonHtml = `
                <button class="admin-login-btn" id="editPlotBtn" style="background: var(--accent); color: #fff; border: none; font-weight: 700; width: 100%; margin-top: 15px; cursor: pointer; border-radius: 8px; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 12px; font-size: 14px;">
                    <i class="fa-solid fa-pen-to-square"></i> Edit Plot Details
                </button>
            `;
        }
    }
    
    const plotAreaYds = parseFloat(String(item.plot_size || '').replace(/[^0-9.]/g, '')) || 200;
    let sqYdRate = 15499; // Default rate per sq. yard (Avatar 2: 15,499)
    if (currentProject === 'avatar1') {
        sqYdRate = 14499; // Avatar 1 rate per sq. yard: 14,499
    } else if (currentProject === 'avatar2') {
        sqYdRate = 15499;
    }
    const estimatedPlotCost = plotAreaYds * sqYdRate;
    const plotStatusUpper = String(item.plot_status || '').toUpperCase().trim();
    const isAvailable = plotStatusUpper === 'AVAILABLE';
    const isResale = plotStatusUpper === 'RESALE';
    const isDealSimulatorAllowed = isDirectorLoggedIn && (isAvailable || isResale);
    const canGenerateQuote = (plotStatusUpper === 'AVAILABLE' || plotStatusUpper === 'HOLD' || plotStatusUpper === 'MORTGAGE' || plotStatusUpper === 'MORTAGAGE' || plotStatusUpper === 'RESALE');

    const rawCustomerName = String(item.customer_name || '').trim();
    const customerNameDisplay = rawCustomerName || (isAvailable ? 'NA' : (isAdminLoggedIn ? 'Not recorded' : 'NA'));

    let emiHtml = '';

    modalBody.innerHTML = `
        <div class="detail-card" style="display: flex; flex-direction: column; gap: 10px;">
            ${conflictWarningHtml}
            <div class="detail-row">
                <span class="detail-label">Plot Number</span>
                <span class="detail-val" style="font-size: 18px; font-weight: 700; color: var(--accent)"># ${item.plot_no}</span>
            </div>
            <div class="detail-row" id="plotCustomerNameRow"><span class="detail-label">Customer Name</span><span class="detail-val" id="plotCustomerName">${escapeDocumentText(customerNameDisplay)}</span></div>
            <div class="detail-row">
                <span class="detail-label">Status</span>
                <span class="status-badge" style="--badge-color: ${color}; --badge-glow: ${color}">${item.plot_status}</span>
            </div>
            <div class="detail-row">
                <span class="detail-label">Plot Area</span>
                <span class="detail-val">${item.plot_size ? item.plot_size + ' Sq. Yards' : 'N/A'}</span>
            </div>
            <div class="detail-row">
                <span class="detail-label">Facing Direction</span>
                <span class="detail-val">${item.facing || 'N/A'}</span>
            </div>

            ${isAdminLoggedIn && item.mortgage_reference === true ? '<div class="detail-row"><span class="detail-label">Staff reference</span><span class="mortgage-reference-tag">Mortgage plot</span></div>' : ''}
            ${currentProject === 'avatar3' ? '<div class="detail-row"><span class="detail-label">Reference / Share</span><span class="detail-val">ASPIREALTY</span></div>' : ''}
            ${emiHtml}
            ${adminCrmHtml}
        </div>
        <button class="admin-login-btn" id="exportPriceQuoteBtn" style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #fff; border: none; font-weight: 700; width: 100%; margin-top: 10px; cursor: pointer; border-radius: 8px; display: ${(isDirectorLoggedIn && canGenerateQuote) ? 'flex' : 'none'}; align-items: center; justify-content: center; gap: 8px; padding: 12px; font-size: 14px; box-shadow: 0 4px 14px rgba(16, 185, 129, 0.3);">
            <i class="fa-solid fa-file-invoice-dollar"></i> Generate Price Quote / PDF
        </button>
        <button class="btn-director-action" id="openDealSimulatorBtn" style="display: ${isDealSimulatorAllowed ? 'flex' : 'none'}; margin-top: 8px;">
            <i class="fa-solid fa-calculator" style="color: #facc15;"></i> Live Deal Closer &amp; Margin Simulator
        </button>
        ${editButtonHtml}
    `;

    if (isAvailable && !isAdminLoggedIn) {
        // Initialize EMI Slider calculations for available plots
        function calculateEmi() {
            const totalPlotCost = plotAreaYds * sqYdRate;
            const downPct = parseFloat(document.getElementById('emiDownRange')?.value) || 20;
            const rateAnnual = parseFloat(document.getElementById('emiRateRange')?.value) || 8.5;
            const tenureYears = parseInt(document.getElementById('emiTenureRange')?.value) || 15;

            if (document.getElementById('emiDownVal')) document.getElementById('emiDownVal').textContent = downPct + '%';
            if (document.getElementById('emiRateVal')) document.getElementById('emiRateVal').textContent = rateAnnual + '%';
            if (document.getElementById('emiTenureVal')) document.getElementById('emiTenureVal').textContent = tenureYears + ' Yrs';

            const principal = totalPlotCost * (1 - (downPct / 100));
            const r = (rateAnnual / 12) / 100;
            const n = tenureYears * 12;

            let emi = 0;
            if (r > 0 && n > 0) {
                emi = (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
            }

            const emiDisplay = document.getElementById('emiMonthlyVal');
            if (emiDisplay) {
                emiDisplay.textContent = '₹ ' + Math.round(emi).toLocaleString('en-IN') + ' / mo';
            }
        }

        ['emiDownRange', 'emiRateRange', 'emiTenureRange'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('input', calculateEmi);
        });

        calculateEmi();

        // Toggle EMI accordion
        const toggleBtn = document.getElementById('emiCalcToggle');
        const calcBody = document.getElementById('emiCalcBody');
        const chevron = document.getElementById('emiChevron');
        if (toggleBtn && calcBody) {
            toggleBtn.addEventListener('click', () => {
                const isHidden = calcBody.style.display === 'none';
                calcBody.style.display = isHidden ? 'flex' : 'none';
                if (chevron) chevron.style.transform = isHidden ? 'rotate(0deg)' : 'rotate(-90deg)';
            });
        }
    }
    
    const exportQuoteBtn = document.getElementById('exportPriceQuoteBtn') || document.getElementById('exportSpecSheetBtn');
    if (exportQuoteBtn) {
        exportQuoteBtn.addEventListener('click', () => {
            exportPriceQuote(plotNo);
        });
    }

    const openSimBtn = document.getElementById('openDealSimulatorBtn');
    if (openSimBtn) {
        openSimBtn.addEventListener('click', () => {
            openDealSimulator(plotNo);
        });
    }

    if (isAdminLoggedIn && !isLockedByOther) {
        const editBtn = document.getElementById('editPlotBtn');
        if (editBtn) {
            editBtn.addEventListener('click', () => {
                openPlotEditForm(plotNo);
            });
        }
    }
    
    modalBackdrop.classList.add('show');
}

function maskName(name) {
    if (!name || name === 'N/A' || name === '') return 'N/A';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) {
        const p = parts[0];
        if (p.length <= 3) return p;
        return p.slice(0, 2) + '*'.repeat(p.length - 3) + p.slice(-1);
    }
    return parts.map((p, idx) => {
        if (idx === 0) return p;
        return p[0] + '*';
    }).join(' ');
}

// Modal Close logic
modalCloseBtn.addEventListener('click', closePlotModal);
modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closePlotModal();
});

const plotModalEl = document.getElementById('plotModal');
if (plotModalEl) {
    ['wheel', 'mousewheel', 'DOMMouseScroll', 'touchmove'].forEach(evt => {
        plotModalEl.addEventListener(evt, (e) => {
            e.stopPropagation();
        }, { passive: true });
    });
    if (typeof L !== 'undefined' && L.DomEvent) {
        L.DomEvent.disableScrollPropagation(plotModalEl);
        L.DomEvent.disableClickPropagation(plotModalEl);
    }
}
mapViewport.addEventListener('click', (e) => {
    if (e.target === mapViewport || e.target === mapContainer || e.target === mapImage) {
        closePlotModal();
    }
});
window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePlotModal();
});

function closePlotModal() {
    highlightSelectedPlot(null);
    modalBackdrop.classList.remove('show');
    
    // Reset active search query & filters when modal is closed
    if (activeSearchPlot) {
        searchInput.value = '';
        searchClearBtn.style.display = 'none';
        searchSuggestions.style.display = 'none';
        document.querySelectorAll('.plot-dot.highlighted').forEach(dot => {
            dot.classList.remove('highlighted');
        });
        activeSearchPlot = null;
        applyFilters();
    }
}

// ----------------------------------------------------
// Statistics & Sidebar Legends
// ----------------------------------------------------

function updateStatistics() {
    // Total count of plots is the count of coordinates mapped
    const totalCount = plotData.length;
    statTotalPlots.textContent = totalCount;
    
    const statusCounts = {
        'AVAILABLE': 0,
        'SOLD': 0,
        'HOLD': 0,
        'MORTGAGE': 0,
        'REGISTERED': 0,
        'RESALE': 0,
        'INVESTOR': 0
    };
    
    // Initialize count with actual database values
    plotData.forEach(item => {
        let status = item.plot_status;
        if (status === 'MORTAGAGE') status = 'MORTGAGE';
        if (status === 'BOOKED') status = 'SOLD';
        
        if (statusCounts[status] !== undefined) {
            statusCounts[status]++;
        } else {
            statusCounts['AVAILABLE']++; 
        }
    });

    // Update Header Counts (Available vs Booked/Sold)
    // Placed dots counts
    const coordsSource = avatarCoordsPool[currentProject] || {};
    const totalPlaced = Object.keys(coordsSource).length;
    
    statAvailablePlots.textContent = statusCounts['AVAILABLE'] + statusCounts['RESALE'] + (currentProject === 'avatar3' ? statusCounts['MORTGAGE'] : 0);
    statBookedPlots.textContent = statusCounts['SOLD'] + statusCounts['REGISTERED'] + statusCounts['HOLD'] + statusCounts['INVESTOR'];
    if (statMortgagePlots) {
        statMortgagePlots.textContent = statusCounts['MORTGAGE'];
    }
    
    let summary=document.getElementById('headerStatusCounts');
    if(!summary) { summary=document.createElement('div');summary.id='headerStatusCounts';summary.className='header-status-counts';document.querySelector('.inventory-summary').appendChild(summary); }
    summary.innerHTML=[['HOLD','Hold'],['REGISTERED','Registered'],['RESALE','Resale']].map(([status,label])=>`<span style="--count-color:${getStatusColor(status)}"><i aria-hidden="true"></i>${label} <strong>${statusCounts[status]||0}</strong></span>`).join('');

    // Render Legend & Stats in Sidebar & Floating Card
    if (statusLegendList) statusLegendList.innerHTML = '';
    const floatingLegendBody = document.getElementById('floatingLegendBody');
    if (floatingLegendBody) floatingLegendBody.innerHTML = '';
    const legendTotal=document.getElementById('legendTotalCount');
    if(legendTotal) legendTotal.textContent=statTotalPlots.textContent+' plots';

    const displayStatuses = [
        { label: 'AVAILABLE', status: 'AVAILABLE' },
        { label: 'SOLD / BOOKED', status: 'SOLD' },
        { label: 'MORTGAGE', status: 'MORTGAGE' },
        { label: 'HOLD', status: 'HOLD' },
        { label: 'REGISTERED', status: 'REGISTERED' },
        { label: 'RESALE', status: 'RESALE' }
    ];

    displayStatuses.forEach(item => {
        const count = item.status === 'AVAILABLE' ? Number(statAvailablePlots.textContent) : (statusCounts[item.status] || 0);
        const color = getStatusColor(item.status);
        
        // Sidebar Row
        if (statusLegendList) {
            const row = document.createElement('div');
            row.className = 'legend-item';
            if (activeFilters.status === item.status) row.classList.add('active');
            row.dataset.status = item.status;
            row.style.setProperty('--status-color', color);
            
            row.innerHTML = `
                <div class="legend-color-label">
                    <span class="legend-color-dot"></span>
                    <span>${item.label}</span>
                </div>
                <span class="legend-count">${count}</span>
            `;
            
            row.addEventListener('click', () => {
                if (activeFilters.status === item.status) {
                    activeFilters.status = null;
                } else {
                    activeFilters.status = item.status;
                }
                applyFilters();
            });
            
            statusLegendList.appendChild(row);
        }

        // Floating On-Screen Card Item
        if (floatingLegendBody) {
            const floatItem = document.createElement('div');
            floatItem.className = 'floating-legend-item';
            floatItem.dataset.status = item.status;
            if (activeFilters.status === item.status) floatItem.classList.add('active');
            floatItem.style.setProperty('--status-color', color);
            
            floatItem.innerHTML = `
                <div class="label-group">
                    <span class="color-dot"></span>
                    <span>${item.label}</span>
                </div>
                <span class="count-badge">${count}</span>
            `;
            
            floatItem.addEventListener('click', () => {
                if (activeFilters.status === item.status) {
                    activeFilters.status = null;
                } else {
                    activeFilters.status = item.status;
                }
                applyFilters();
            });
            
            floatingLegendBody.appendChild(floatItem);
        }
    });
}

// ----------------------------------------------------
// Coordinate Mapper Tool Implementation
// ----------------------------------------------------

function setupMapper() {
    toggleMapperBtn.addEventListener('click', () => {
        isMapperMode = !isMapperMode;
        if (isMapperMode) {
            toggleMapperBtn.textContent = 'Stop';
            toggleMapperBtn.style.backgroundColor = 'var(--status-registered)';
            mapperPanel.style.display = 'block';
            renderMapperPlotList();
            highlightActiveMapperButton();
        } else {
            toggleMapperBtn.textContent = 'Start';
            toggleMapperBtn.style.backgroundColor = '';
            mapperPanel.style.display = 'none';
        }
    });

    mapperActivePlot.addEventListener('input', (e) => {
        activeMapperPlot = parseInt(e.target.value) || 1;
        highlightActiveMapperButton();
    });

    mapperExportBtn.addEventListener('click', () => {
        const coordsSource = avatarCoordsPool[currentProject] || {};
        const configCode = `const plotCoordinates = ${JSON.stringify(coordsSource, null, 4)};`;
        
        modalBody.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 12px; text-align: left;">
                <p style="font-size: 13px; color: var(--text-secondary);">Copy the code below and paste it into the file <strong>plot_coords.js</strong> in your project directory:</p>
                <textarea id="exportTextarea" readonly style="width: 100%; height: 250px; background: var(--bg-tertiary); border: 1px solid var(--border-color); color: #fff; padding: 10px; border-radius: 8px; font-family: monospace; font-size: 11px; outline: none; resize: none;" onclick="this.select()">${configCode}</textarea>
                <button id="copyExportBtn" class="admin-login-btn" style="background-color: var(--status-available); color: #fff; border: none; font-weight: 700; width: 100%;">
                    <i class="fa-solid fa-copy"></i> Copy to Clipboard
                </button>
            </div>
        `;
        
        document.getElementById('copyExportBtn').addEventListener('click', () => {
            const textarea = document.getElementById('exportTextarea');
            textarea.select();
            navigator.clipboard.writeText(textarea.value);
            document.getElementById('copyExportBtn').innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
        });
        
        // Show modal
        modalBackdrop.classList.add('show');
    });
}

function renderMapperPlotList() {
    mapperPlotList.innerHTML = '';
    let maxPlots = 206;
    if (currentProject === 'avatar2') {
        maxPlots = 96;
    } else if (currentProject === 'avatar1') {
        maxPlots = 328;
    }
    const coordsSource = avatarCoordsPool[currentProject] || {};
    for (let i = 1; i <= maxPlots; i++) {
        const btn = document.createElement('button');
        btn.id = `mapper-btn-${i}`;
        btn.style.padding = '4px';
        btn.style.fontSize = '10px';
        btn.style.fontFamily = 'monospace';
        btn.style.border = '1px solid var(--border-color)';
        btn.style.borderRadius = '4px';
        btn.style.cursor = 'pointer';
        
        // Style based on placement state
        const isPlaced = coordsSource[i] !== undefined;
        btn.style.backgroundColor = isPlaced ? 'rgba(16, 185, 129, 0.2)' : 'var(--bg-tertiary)';
        btn.style.color = isPlaced ? 'var(--status-available)' : 'var(--text-secondary)';
        btn.style.borderColor = isPlaced ? 'var(--status-available)' : 'var(--border-color)';
        
        btn.textContent = i;
        btn.addEventListener('click', () => {
            activeMapperPlot = i;
            mapperActivePlot.value = i;
            highlightActiveMapperButton();
        });
        mapperPlotList.appendChild(btn);
    }
}

function highlightActiveMapperButton() {
    document.querySelectorAll('#mapperPlotList button').forEach(btn => {
        btn.style.outline = 'none';
        btn.style.boxShadow = 'none';
    });
    const activeBtn = document.getElementById(`mapper-btn-${activeMapperPlot}`);
    if (activeBtn) {
        activeBtn.style.outline = '2px solid var(--accent)';
        activeBtn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
}

function handleMapClick(e) {
    if (!isMapperMode) return;
    
    // Get click coords relative to the mapImage
    const rect = mapImage.getBoundingClientRect();
    const clickX = (e.clientX - rect.left) / zoomScale;
    const clickY = (e.clientY - rect.top) / zoomScale;
    
    let origLeft, origTop;
    if (currentProject === 'avatar3') {
        AVATAR3_SCHEMATIC_COORDS[String(activeMapperPlot)] = [
            Math.round(clickX * 10) / 10,
            Math.round(clickY * 10) / 10
        ];
        const mapped = invertAvatar3SchematicPoint(clickX, clickY);
        origLeft = mapped.left;
        origTop = mapped.top;
    } else {
        origLeft = Math.round(clickX);
        origTop = Math.round(clickY);
    }
    
    // Save coordinate point
    const coordsSource = avatarCoordsPool[currentProject] || {};
    coordsSource[activeMapperPlot] = {
        left: origLeft,
        top: origTop
    };
    
    // Update marker renderings
    renderPlotDots();
    
    // Mark plot button in list as placed
    const activeBtn = document.getElementById(`mapper-btn-${activeMapperPlot}`);
    if (activeBtn) {
        activeBtn.style.backgroundColor = 'rgba(16, 185, 129, 0.2)';
        activeBtn.style.color = 'var(--status-available)';
        activeBtn.style.borderColor = 'var(--status-available)';
    }
    
    // Advance mapper active selection to the next plot number
    let maxPlots = 206;
    if (currentProject === 'avatar2') {
        maxPlots = 96;
    } else if (currentProject === 'avatar1') {
        maxPlots = 328;
    }
    if (activeMapperPlot < maxPlots) {
        activeMapperPlot++;
        mapperActivePlot.value = activeMapperPlot;
        highlightActiveMapperButton();
    }
}

// ----------------------------------------------------
// Mobile Sidebar Responsive Logic
// ----------------------------------------------------

function setupMobileSidebar() {
    let backdrop = document.querySelector('.sidebar-backdrop');
    if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.className = 'sidebar-backdrop';
        document.body.appendChild(backdrop);
    }

    function openSidebar() {
        sidebar.classList.add('show');
        if (backdrop) backdrop.classList.add('active');
    }

    function closeSidebar() {
        sidebar.classList.remove('show');
        if (backdrop) backdrop.classList.remove('active');
    }

    if (sidebarToggleBtn) {
        sidebarToggleBtn.addEventListener('click', openSidebar);
    }
    if (sidebarCloseBtn) {
        sidebarCloseBtn.addEventListener('click', closeSidebar);
    }
    if (backdrop) {
        backdrop.addEventListener('click', closeSidebar);
    }
    
    // Close sidebar on suggestions select or filter select in mobile
    sidebar.addEventListener('click', (e) => {
        if (window.innerWidth <= 992) {
            if (e.target.closest('.suggestion-item') || e.target.closest('.filter-pill') || e.target.closest('.legend-item') || e.target.closest('.project-nav-btn')) {
                closeSidebar();
            }
        }
    });
}

// ----------------------------------------------------
// Staff / Director Admin CMS Implementation
// ----------------------------------------------------

let userRole = sessionStorage.getItem('userRole') || (sessionStorage.getItem('isAdminLoggedIn') === 'true' ? 'director' : null);
let isAdminLoggedIn = !!userRole;
let isDirectorLoggedIn = userRole === 'director';
let isStaffLoggedIn = userRole === 'staff';

// Admin DOM elements
const loginModalBackdrop = document.getElementById('loginModalBackdrop');
const loginModalCloseBtn = document.getElementById('loginModalCloseBtn');
const loginForm = document.getElementById('loginForm');
const loginUsername = document.getElementById('loginUsername');
const loginPassword = document.getElementById('loginPassword');
const loginError = document.getElementById('loginError');
const sidebarFooter = document.getElementById('sidebarFooter');

function setupAdmin() {
    const staffBtn = document.getElementById('staffLoginBtn');
    if (staffBtn) {
        staffBtn.addEventListener('click', () => {
            if (isAdminLoggedIn) return;
            loginModalBackdrop.classList.add('show');
            loginError.style.display = 'none';
            loginForm.reset();
        });
    }

    const tabStaff = document.getElementById('tabStaffLogin');
    const tabDirector = document.getElementById('tabDirectorLogin');
    const loginModalTitle = document.getElementById('loginModalTitle');
    const loginSubmitBtn = document.getElementById('loginSubmitBtn');
    const loginUsernameLabel = document.getElementById('loginUsernameLabel');

    if (tabStaff && tabDirector) {
        tabStaff.addEventListener('click', () => {
            tabStaff.classList.add('active');
            tabDirector.classList.remove('active');
            tabStaff.style.background = 'var(--accent)';
            tabStaff.style.color = '#fff';
            tabDirector.style.background = 'transparent';
            tabDirector.style.color = 'var(--text-secondary)';
            if (loginModalTitle) loginModalTitle.innerHTML = '<i class="fa-solid fa-user-shield"></i> Staff Login';
            if (loginSubmitBtn) loginSubmitBtn.textContent = 'Login as Staff';
            if (loginUsernameLabel) loginUsernameLabel.textContent = 'Staff Username';
            loginUsername.placeholder = 'Enter staff username';
            loginError.style.display = 'none';
        });

        tabDirector.addEventListener('click', () => {
            tabDirector.classList.add('active');
            tabStaff.classList.remove('active');
            tabDirector.style.background = 'linear-gradient(135deg, #eab308, #ca8a04)';
            tabDirector.style.color = '#000';
            tabStaff.style.background = 'transparent';
            tabStaff.style.color = 'var(--text-secondary)';
            if (loginModalTitle) loginModalTitle.innerHTML = '<i class="fa-solid fa-crown" style="color: #facc15;"></i> Director Login';
            if (loginSubmitBtn) loginSubmitBtn.textContent = 'Login as Director';
            if (loginUsernameLabel) loginUsernameLabel.textContent = 'Director Login ID';
            loginUsername.placeholder = 'Enter Director ID (Aspirealty Avatar)';
            loginError.style.display = 'none';
        });
    }

    const togglePasswordBtn = document.getElementById('togglePasswordBtn');
    const togglePasswordIcon = document.getElementById('togglePasswordIcon');
    if (togglePasswordBtn && loginPassword) {
        togglePasswordBtn.addEventListener('click', () => {
            const isPassword = loginPassword.type === 'password';
            loginPassword.type = isPassword ? 'text' : 'password';
            if (togglePasswordIcon) {
                togglePasswordIcon.className = isPassword ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';
            }
        });
    }

    const simCloseBtn = document.getElementById('dealSimulatorCloseBtn');
    const simBackdrop = document.getElementById('dealSimulatorModalBackdrop');
    if (simCloseBtn) {
        simCloseBtn.addEventListener('click', () => {
            simBackdrop.classList.remove('show');
        });
    }
    if (simBackdrop) {
        simBackdrop.addEventListener('click', (e) => {
            if (e.target === simBackdrop) simBackdrop.classList.remove('show');
        });
    }

    if (loginModalCloseBtn) {
        loginModalCloseBtn.addEventListener('click', () => {
            loginModalBackdrop.classList.remove('show');
        });
    }

    if (loginModalBackdrop) {
        loginModalBackdrop.addEventListener('click', (e) => {
            if (e.target === loginModalBackdrop) {
                loginModalBackdrop.classList.remove('show');
            }
        });
    }

    if (loginForm) {
        loginForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const username = loginUsername.value.trim().toLowerCase();
            const password = loginPassword.value;

            // Credentials check for Director vs Staff
            if (['aspirealty avatar', 'aspireality avatar'].includes(username) && password === 'rudravatar123@asp') {
                userRole = 'director';
                isAdminLoggedIn = true;
                isDirectorLoggedIn = true;
                isStaffLoggedIn = false;
                sessionStorage.setItem('userRole', 'director');
                sessionStorage.setItem('isAdminLoggedIn', 'true');
                loginModalBackdrop.classList.remove('show');
                setupAdminState();
                renderPlotDots();
                document.getElementById('loginPassword').value = '';
                document.getElementById('staffLoginBtn')?.setAttribute('title','Signed in as Director');
            } else if (username === 'admin' && password === 'admin') {
                userRole = 'staff';
                isAdminLoggedIn = true;
                isDirectorLoggedIn = false;
                isStaffLoggedIn = true;
                sessionStorage.setItem('userRole', 'staff');
                sessionStorage.setItem('isAdminLoggedIn', 'true');
                loginModalBackdrop.classList.remove('show');
                setupAdminState();
                renderPlotDots();
                document.getElementById('loginPassword').value = '';
            } else {
                loginError.style.display = 'block';
            }
        });
    }
}

function updateSimulatedLocks() {
    simulatedLocks = {};
    if (!isAdminLoggedIn) return;
    
    const coordsSource = avatarCoordsPool[currentProject] || {};
    const coordsKeys = Object.keys(coordsSource);
    if (coordsKeys.length === 0) return;
    
    const agents = ["Suresh K.", "Anitha M.", "Kiran P.", "Rajesh V."];
    const count = Math.min(2, coordsKeys.length);
    for (let i = 0; i < count; i++) {
        let attempts = 0;
        let randomPlot;
        do {
            randomPlot = coordsKeys[Math.floor(Math.random() * coordsKeys.length)];
            attempts++;
        } while (simulatedLocks[randomPlot] && attempts < 20);
        
        const randomAgent = agents[(i + Math.floor(Math.random() * 4)) % agents.length];
        const randomTime = Math.floor(Math.random() * 8) + 2; // 2 to 10 mins ago
        
        simulatedLocks[randomPlot] = {
            agent: randomAgent,
            timeAgo: randomTime
        };
    }
}

function togglePitchMode() {
    let styleTag = document.getElementById('pitchModeStyle');
    if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = 'pitchModeStyle';
        styleTag.textContent = `
            .pitch-mode-active #sidebar {
                display: none !important;
            }
            .pitch-mode-active .header-bar {
                display: none !important;
            }
            .pitch-mode-active .dashboard-container {
                grid-template-columns: 1fr !important;
                padding: 0 !important;
                height: 100vh !important;
                width: 100vw !important;
            }
            .pitch-mode-active .main-content {
                padding: 0 !important;
                height: 100vh !important;
                width: 100vw !important;
                overflow: hidden !important;
            }
            .pitch-mode-active .map-viewport-wrapper {
                height: 100vh !important;
                border-radius: 0 !important;
                border: none !important;
            }
            .pitch-mode-active #adminBanner {
                display: none !important;
            }
        `;
        document.head.appendChild(styleTag);
    }
    
    document.body.classList.toggle('pitch-mode-active');
    
    const isPitchActive = document.body.classList.contains('pitch-mode-active');
    if (isPitchActive) {
        let exitBtn = document.getElementById('exitPitchModeBtn');
        if (!exitBtn) {
            exitBtn = document.createElement('button');
            exitBtn.id = 'exitPitchModeBtn';
            exitBtn.style.cssText = 'position: fixed; top: 15px; right: 15px; z-index: 10000; background: rgba(0, 0, 0, 0.85); backdrop-filter: blur(10px); border: 1px solid rgba(255, 255, 255, 0.2); color: #fff; padding: 10px 18px; border-radius: 30px; font-weight: 700; font-size: 12px; cursor: pointer; display: flex; align-items: center; gap: 8px; box-shadow: 0 4px 15px rgba(0,0,0,0.6); transition: all 0.2s ease; font-family: var(--font-body);';
            exitBtn.innerHTML = '<i class="fa-solid fa-desktop"></i> Exit Pitch Mode';
            exitBtn.addEventListener('click', () => {
                document.body.classList.remove('pitch-mode-active');
                exitBtn.remove();
                window.dispatchEvent(new Event('resize'));
            });
            document.body.appendChild(exitBtn);
        }
    } else {
        const exitBtn = document.getElementById('exitPitchModeBtn');
        if (exitBtn) exitBtn.remove();
    }
    
    setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
    }, 100);
}

function setupAdminState() {
    if (!sidebarFooter) return;

    if (isAdminLoggedIn) {
        updateSimulatedLocks();
        if (!window.lockIntervalId) {
            window.lockIntervalId = setInterval(() => {
                if (isAdminLoggedIn) {
                    updateSimulatedLocks();
                    renderPlotDots();
                }
            }, 30000);
        }
        if (mapperSection) mapperSection.style.display = 'block';
        
        const roleBadgeHtml = isDirectorLoggedIn 
            ? `<div style="grid-column: span 2; text-align: center; background: linear-gradient(135deg, rgba(234, 179, 8, 0.2), rgba(202, 138, 4, 0.3)); border: 1px solid #facc15; color: #facc15; padding: 6px; border-radius: 8px; font-weight: 800; font-size: 11.5px; display: flex; align-items: center; justify-content: center; gap: 6px;"><i class="fa-solid fa-crown"></i> Director Mode</div>`
            : `<div style="grid-column: span 2; text-align: center; background: rgba(59, 130, 246, 0.15); border: 1px solid #3b82f6; color: #60a5fa; padding: 6px; border-radius: 8px; font-weight: 800; font-size: 11.5px; display: flex; align-items: center; justify-content: center; gap: 6px;"><i class="fa-solid fa-user-shield"></i> Staff Mode</div>`;

        sidebarFooter.innerHTML = `
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; width: 100%;">
                ${roleBadgeHtml}
                <button class="admin-login-btn" id="sidebarShareBtn" style="background: linear-gradient(135deg, #2563eb, #1d4ed8); color: #fff; border: none; font-weight: 700; cursor: pointer; padding: 8px 10px; border-radius: 8px; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 12px; grid-column: span 2;">
                    <i class="fa-solid fa-share-nodes"></i> Share Current Layout Link
                </button>
                <button class="admin-login-btn" id="exportDbBtn" style="background-color: var(--accent); color: #fff; border: none; font-weight: 700; cursor: pointer; padding: 8px 6px; border-radius: 8px; display: flex; align-items: center; justify-content: center; gap: 4px; font-size: 11px;">
                    <i class="fa-solid fa-download"></i> Export Data
                </button>
                <button class="admin-login-btn" id="resetDbBtn" style="background-color: rgba(255,255,255,0.05); color: var(--text-secondary); border: 1px solid var(--border-color); font-weight: 600; cursor: pointer; padding: 8px 6px; border-radius: 8px; display: flex; align-items: center; justify-content: center; gap: 4px; font-size: 11px;">
                    <i class="fa-solid fa-rotate-left"></i> Reset
                </button>
                <button class="admin-login-btn" id="logoutBtn" style="background-color: var(--status-registered); color: #fff; border: none; font-weight: 700; cursor: pointer; padding: 8px 10px; border-radius: 8px; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 12px; grid-column: span 2;">
                    <i class="fa-solid fa-arrow-right-from-bracket"></i> Logout
                </button>
            </div>
        `;

        const sidebarShare = document.getElementById('sidebarShareBtn');
        if (sidebarShare) {
            sidebarShare.addEventListener('click', shareLayoutLink);
        }

        function performLogout() {
            userRole = null;
            isAdminLoggedIn = false;
            isDirectorLoggedIn = false;
            isStaffLoggedIn = false;
            sessionStorage.removeItem('userRole');
            sessionStorage.removeItem('isAdminLoggedIn');
            if (window.lockIntervalId) {
                clearInterval(window.lockIntervalId);
                window.lockIntervalId = null;
            }
            if (document.body.classList.contains('pitch-mode-active')) {
                document.body.classList.remove('pitch-mode-active');
            }
            const exitBtn = document.getElementById('exitPitchModeBtn');
            if (exitBtn) exitBtn.remove();
            

            window.location.reload();
        }

        // DB Export handler
        document.getElementById('exportDbBtn').addEventListener('click', () => {
            const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(plotData, null, 4));
            const downloadAnchor = document.createElement('a');
            downloadAnchor.setAttribute("href", dataStr);
            downloadAnchor.setAttribute("download", "data.json");
            document.body.appendChild(downloadAnchor);
            downloadAnchor.click();
            downloadAnchor.remove();
        });

        // DB Reset handler
        document.getElementById('resetDbBtn').addEventListener('click', () => {
            if (confirm('Are you sure you want to discard all local admin edits and reset back to the default spreadsheet data?')) {
                localStorage.removeItem('aspire_avatar3_data');
                window.location.reload();
            }
        });

        // Sidebar Logout handler
        const logoutBtn = document.getElementById('logoutBtn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', performLogout);
        }

        // Setup top indicator banner with Admin Logout at top right corner
        let banner = document.getElementById('adminBanner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'adminBanner';
            banner.style.cssText = 'background: linear-gradient(90deg, #b45309, #d97706); color: #fff; padding: 6px 16px; font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: space-between; width: 100%; z-index: 1000; position: relative; box-shadow: 0 2px 10px rgba(0,0,0,0.2);';
            banner.innerHTML = `
                <div style="display: flex; align-items: center; gap: 8px;">
                    <i class="fa-solid fa-user-shield"></i> Staff workspace &bull; Plot management
                </div>
                <div style="display: flex; align-items: center; gap: 10px;">
                    <button id="adminShareBtn" style="background: linear-gradient(135deg, #2563eb, #1d4ed8); border: 1px solid rgba(255,255,255,0.4); color: #fff; padding: 5px 12px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                        <i class="fa-solid fa-share-nodes"></i> Share Layout
                    </button>
                    <button id="togglePitchModeBtn" style="background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.25); color: #fff; padding: 5px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 4px;">
                        <i class="fa-solid fa-desktop"></i> Pitch Mode
                    </button>
                    <button id="topLogoutBtn" style="background: #dc2626; border: 1px solid rgba(255,255,255,0.4); color: #fff; padding: 5px 14px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 2px 6px rgba(0,0,0,0.3);">
                        <i class="fa-solid fa-right-from-bracket"></i> Admin Logout
                    </button>
                </div>
            `;
            document.body.insertBefore(banner, document.body.firstChild);
            
            const adminShareBtn = document.getElementById('adminShareBtn');
            if (adminShareBtn) {
                adminShareBtn.addEventListener('click', shareLayoutLink);
            }

            const togglePitchBtn = document.getElementById('togglePitchModeBtn');
            if (togglePitchBtn) {
                togglePitchBtn.addEventListener('click', () => {
                    togglePitchMode();
                });
            }

            const topLogoutBtn = document.getElementById('topLogoutBtn');
            if (topLogoutBtn) {
                topLogoutBtn.addEventListener('click', performLogout);
            }
        }
    } else {
        if (mapperSection) mapperSection.style.display = 'none';

        sidebarFooter.innerHTML = `
            <button class="admin-login-btn" id="staffLoginBtn" style="border: none; cursor: pointer; width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px;">
                <i class="fa-solid fa-lock"></i> Staff Login
            </button>
        `;

        const banner = document.getElementById('adminBanner');
        if (banner) banner.remove();

        const staffBtn = document.getElementById('staffLoginBtn');
        if (staffBtn) {
            staffBtn.addEventListener('click', () => {
                loginModalBackdrop.classList.add('show');
                loginError.style.display = 'none';
                loginForm.reset();
            });
        }
    }
    if (isAdminLoggedIn) {
        const referenceButton=document.createElement('button');
        referenceButton.type='button';referenceButton.className='admin-login-btn mortgage-reference-control';
        referenceButton.textContent='Mortgage plot reference';
        referenceButton.addEventListener('click',openMortgageReference);
        sidebarFooter.prepend(referenceButton);
    }
}

function openMortgageReference() {
    if (!isAdminLoggedIn) return;
    const plots=plotData.filter(plot=>plot.mortgage_reference===true);
    const dialog=document.createElement('dialog');
    dialog.className='mortgage-reference-dialog'; dialog.setAttribute('aria-label','Mortgage plot reference');
    const heading=document.createElement('h3'); heading.textContent='Mortgage plot reference';
    const explanation=document.createElement('p');
    explanation.textContent='This tag stays with the plot when its sale status changes. Staff reference only.';
    const close=document.createElement('button'); close.type='button'; close.textContent='Close';
    close.addEventListener('click',()=>dialog.close());
    const header=document.createElement('header');header.append(heading,close);
    const list=document.createElement('div');list.className='mortgage-reference-list';
    if (!plots.length) list.textContent='No mortgage plots recorded for this project.';
    plots.forEach(plot=>{
        const button=document.createElement('button');button.type='button';
        button.textContent='Plot #'+plot.plot_no+' · '+plot.plot_status;
        button.addEventListener('click',()=>{dialog.close();openPlotModal(String(plot.plot_no));});
        list.append(button);
    });
    dialog.append(header,explanation,list);document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove());dialog.showModal();
}

function shareLayoutLink() {
    const projName = currentProject === 'avatar1' ? 'Avatar 1' : (currentProject === 'avatar2' ? 'Avatar 2' : 'Avatar 3');
    
    // Always use the production GitHub Pages URL for customer-facing share links
    const PRODUCTION_BASE_URL = 'https://rohithvaddem.github.io/avatar3-layout/';
    const shareUrl = PRODUCTION_BASE_URL + 'avatar%20' + currentProject.slice(-1) + '.html?share=true';

    showShareModal(projName, shareUrl);
}

function showShareModal(projName, shareUrl) {
    // Remove existing modal to always rebuild with fresh content
    const existing = document.getElementById('shareModalBackdrop');
    if (existing) existing.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'shareModalBackdrop';
    backdrop.style.cssText = 'display: flex; align-items: center; justify-content: center; z-index: 10000; background: rgba(0,0,0,0.8); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); position: fixed; inset: 0; animation: fadeIn 0.2s ease;';
    
    const whatsappMsg = encodeURIComponent(`🏡 *Aspirealty ${projName} — Interactive Digital Layout*\n\nExplore available plots, pricing & complete layout details here:\n${shareUrl}\n\n✅ Real-time plot availability\n✅ Instant price quotation\n✅ Interactive map with all details`);
    const whatsappUrl = `https://wa.me/?text=${whatsappMsg}`;

    backdrop.innerHTML = `
        <div style="max-width: 520px; width: 92%; background: linear-gradient(145deg, #0f172a 0%, #1e293b 100%); border: 1.5px solid rgba(59, 130, 246, 0.5); border-radius: 16px; padding: 28px; color: #fff; box-shadow: 0 20px 60px rgba(0,0,0,0.6), 0 0 30px rgba(59, 130, 246, 0.15); animation: scaleIn 0.25s ease;">
            
            <!-- Header -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px;">
                <div>
                    <h3 style="font-size: 18px; font-weight: 800; color: #60a5fa; margin: 0 0 4px 0; display: flex; align-items: center; gap: 8px;">
                        <i class="fa-solid fa-share-nodes"></i> Share ${projName} Layout
                    </h3>
                    <p style="font-size: 11.5px; color: #64748b; margin: 0; font-weight: 600;">Generate a customer-facing link for this layout</p>
                </div>
                <button id="closeShareModalBtn" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.1); color: #94a3b8; width: 32px; height: 32px; border-radius: 8px; font-size: 14px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.15s;">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            
            <!-- Info Card -->
            <div style="background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.2); border-radius: 10px; padding: 14px 16px; margin-bottom: 18px;">
                <div style="font-size: 12px; color: #93c5fd; font-weight: 700; margin-bottom: 8px; display: flex; align-items: center; gap: 6px;">
                    <i class="fa-solid fa-circle-info"></i> What the customer will see:
                </div>
                <ul style="font-size: 11.5px; color: #cbd5e1; margin: 0; padding-left: 18px; line-height: 1.8;">
                    <li>Only the <strong style="color: #60a5fa;">${projName}</strong> interactive layout map</li>
                    <li>Real-time plot availability & status colors</li>
                    <li>Plot details modal with size, facing & pricing</li>
                    <li>No project switching or admin controls visible</li>
                </ul>
            </div>
            
            <!-- Clickable Link Preview -->
            <div style="margin-bottom: 14px;">
                <label style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px; display: block;">Shareable Link</label>
                <div style="background: #0f172a; border: 1.5px solid #334155; border-radius: 10px; padding: 12px 14px; display: flex; align-items: center; gap: 10px;">
                    <div id="shareUrlLinkContainer" style="flex: 1; word-break: break-all; line-height: 1.5;"></div>
                    <button id="btnOpenLink" title="Open in new tab" style="background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15); color: #94a3b8; width: 34px; height: 34px; border-radius: 8px; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 13px; flex-shrink: 0; transition: all 0.15s;">
                        <i class="fa-solid fa-arrow-up-right-from-square"></i>
                    </button>
                </div>
            </div>
            
            <!-- Action Buttons Row -->
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px;">
                <button id="btnCopyShareModal" style="background: linear-gradient(135deg, #2563eb, #1d4ed8); color: #fff; border: none; padding: 12px 16px; border-radius: 10px; font-size: 13px; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; transition: all 0.2s; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.35);">
                    <i class="fa-solid fa-copy"></i> Copy Link
                </button>
                <a href="${whatsappUrl}" target="_blank" style="background: linear-gradient(135deg, #16a34a, #15803d); color: #fff; border: none; padding: 12px 16px; border-radius: 10px; font-size: 13px; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; text-decoration: none; transition: all 0.2s; box-shadow: 0 4px 12px rgba(22, 163, 74, 0.35);">
                    <i class="fa-brands fa-whatsapp" style="font-size: 16px;"></i> Share via WhatsApp
                </a>
            </div>
            
            <!-- Copy Success Notice -->
            <div id="shareCopyNotice" style="display: none; background: rgba(34, 197, 94, 0.12); border: 1.5px solid rgba(34, 197, 94, 0.4); color: #4ade80; padding: 10px 14px; border-radius: 8px; font-size: 12.5px; font-weight: 700; text-align: center; animation: fadeIn 0.2s ease;">
                <i class="fa-solid fa-circle-check"></i> Link copied to clipboard successfully!
            </div>
        </div>
    `;
    document.body.appendChild(backdrop);

    // Programmatically create the clickable link (avoids innerHTML escaping issues)
    const linkContainer = document.getElementById('shareUrlLinkContainer');
    if (linkContainer) {
        const linkEl = document.createElement('a');
        linkEl.href = shareUrl;
        linkEl.target = '_blank';
        linkEl.rel = 'noopener noreferrer';
        linkEl.textContent = shareUrl;
        linkEl.style.cssText = 'color: #38bdf8; font-size: 12.5px; font-weight: 600; text-decoration: underline; text-decoration-color: rgba(56, 189, 248, 0.4); text-underline-offset: 3px; cursor: pointer; display: block;';
        linkEl.addEventListener('mouseenter', () => { linkEl.style.color = '#7dd3fc'; linkEl.style.textDecorationColor = '#7dd3fc'; });
        linkEl.addEventListener('mouseleave', () => { linkEl.style.color = '#38bdf8'; linkEl.style.textDecorationColor = 'rgba(56, 189, 248, 0.4)'; });
        linkContainer.appendChild(linkEl);
    }

    // Close button
    document.getElementById('closeShareModalBtn').addEventListener('click', () => {
        backdrop.remove();
    });

    // Click outside to close
    backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.remove();
    });

    // ESC key to close
    const escHandler = (e) => {
        if (e.key === 'Escape') {
            backdrop.remove();
            document.removeEventListener('keydown', escHandler);
        }
    };
    document.addEventListener('keydown', escHandler);

    // Open in new tab button
    document.getElementById('btnOpenLink').addEventListener('click', () => {
        window.open(shareUrl, '_blank');
    });

    // Copy button
    document.getElementById('btnCopyShareModal').addEventListener('click', () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(shareUrl).then(() => {
                showCopySuccess();
            }).catch(() => {
                fallbackCopy();
            });
        } else {
            fallbackCopy();
        }
    });

    function fallbackCopy() {
        const textarea = document.createElement('textarea');
        textarea.value = shareUrl;
        textarea.style.cssText = 'position: fixed; left: -9999px;';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
        showCopySuccess();
    }

    function showCopySuccess() {
        const notice = document.getElementById('shareCopyNotice');
        if (notice) {
            notice.style.display = 'block';
            const copyBtn = document.getElementById('btnCopyShareModal');
            if (copyBtn) {
                copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
                copyBtn.style.background = 'linear-gradient(135deg, #16a34a, #15803d)';
            }
            setTimeout(() => {
                if (notice) notice.style.display = 'none';
                if (copyBtn) {
                    copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy Link';
                    copyBtn.style.background = 'linear-gradient(135deg, #2563eb, #1d4ed8)';
                }
            }, 3000);
        }
    }
}

function openPlotEditForm(plotNo) {
    const item = plotData.find(p => String(p.plot_no) === String(plotNo)) || {
        plot_no: plotNo,
        plot_size: '',
        facing: 'East',
        plot_status: 'AVAILABLE',
        dim_north: '-',
        dim_south: '-',
        dim_east: '-',
        dim_west: '-',
        customer_name: '',
        customer_phone: '',
        customer_email: '',
        lead_source: 'Website',
        pipeline_stage: 'Inquiry',
        crm_notes: []
    };

    modalBody.innerHTML = `
        <div class="edit-plot-form" style="display: flex; flex-direction: column; gap: 12px; text-align: left; max-height: 70vh; overflow-y: auto; padding-right: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 8px; margin-bottom: 8px;">
                <span style="font-weight: 700; color: var(--accent); font-size: 16px;"><i class="fa-solid fa-edit"></i> Edit Plot #${item.plot_no}</span>
                <button id="cancelEditBtn" style="background: none; border: none; color: var(--text-secondary); cursor: pointer; font-size: 13px; font-weight: 600; display: flex; align-items: center; gap: 4px;">
                    <i class="fa-solid fa-xmark"></i> Cancel
                </button>
            </div>
            
            <div style="display: flex; flex-direction: column; gap: 4px;">
                <label style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Plot Status</label>
                <select id="editStatus" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: #fff; padding: 8px 10px; border-radius: 6px; font-size: 13px; outline: none; width: 100%;">
                    <option value="AVAILABLE" ${item.plot_status === 'AVAILABLE' ? 'selected' : ''}>AVAILABLE</option>
                    <option value="SOLD" ${item.plot_status === 'SOLD' ? 'selected' : ''}>SOLD</option>
                    <option value="MORTGAGE" ${item.plot_status === 'MORTGAGE' ? 'selected' : ''}>MORTGAGE</option>
                    <option value="HOLD" ${item.plot_status === 'HOLD' ? 'selected' : ''}>HOLD</option>
                    <option value="REGISTERED" ${item.plot_status === 'REGISTERED' ? 'selected' : ''}>REGISTERED</option>
                    <option value="RESALE" ${item.plot_status === 'RESALE' ? 'selected' : ''}>RESALE</option>
                </select>
            </div>
            
            <div style="display: flex; flex-direction: column; gap: 4px;">
                <label style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Plot Size (Sq. Yards)</label>
                <input type="text" id="editSize" value="${item.plot_size || ''}" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: #fff; padding: 8px 10px; border-radius: 6px; font-size: 13px; outline: none;">
            </div>
            
            <div style="display: flex; flex-direction: column; gap: 4px;">
                <label style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Facing Direction</label>
                <select id="editFacing" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: #fff; padding: 8px 10px; border-radius: 6px; font-size: 13px; outline: none; width: 100%;">
                    <option value="East" ${item.facing === 'East' ? 'selected' : ''}>East</option>
                    <option value="West" ${item.facing === 'West' ? 'selected' : ''}>West</option>
                    <option value="North" ${item.facing === 'North' ? 'selected' : ''}>North</option>
                    <option value="South" ${item.facing === 'South' ? 'selected' : ''}>South</option>
                    <option value="North-East" ${item.facing === 'North-East' ? 'selected' : ''}>North-East</option>
                    <option value="North-West" ${item.facing === 'North-West' ? 'selected' : ''}>North-West</option>
                    <option value="South-East" ${item.facing === 'South-East' ? 'selected' : ''}>South-East</option>
                    <option value="South-West" ${item.facing === 'South-West' ? 'selected' : ''}>South-West</option>
                    <option value="East (Cross)" ${item.facing === 'East (Cross)' ? 'selected' : ''}>East (Cross)</option>
                    <option value="West (Cross)" ${item.facing === 'West (Cross)' ? 'selected' : ''}>West (Cross)</option>
                    <option value="North (Cross)" ${item.facing === 'North (Cross)' ? 'selected' : ''}>North (Cross)</option>
                </select>
            </div>
            


            <!-- CRM Editing Fields -->
            <div style="font-weight: 700; color: var(--accent); font-size: 14px; margin-top: 15px; border-top: 1px dashed rgba(255,255,255,0.15); padding-top: 12px; display: flex; align-items: center; gap: 6px;">
                <i class="fa-solid fa-address-card"></i> CRM & Lead Editing
            </div>

            <div style="display: flex; flex-direction: column; gap: 4px;">
                <label style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Client Name</label>
                <input type="text" id="editCustomerName" value="${item.customer_name || ''}" placeholder="e.g. Anil Kumar" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: #fff; padding: 8px 10px; border-radius: 6px; font-size: 13px; outline: none;">
            </div>

            <div style="display: flex; flex-direction: column; gap: 4px;">
                <label style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Phone Number</label>
                <input type="text" id="editCustomerPhone" value="${item.customer_phone || ''}" placeholder="e.g. +91 98765 43210" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: #fff; padding: 8px 10px; border-radius: 6px; font-size: 13px; outline: none;">
            </div>

            <div style="display: flex; flex-direction: column; gap: 4px;">
                <label style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Email Address</label>
                <input type="email" id="editCustomerEmail" value="${item.customer_email || ''}" placeholder="e.g. anil.k@example.com" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: #fff; padding: 8px 10px; border-radius: 6px; font-size: 13px; outline: none;">
            </div>

            <div style="display: flex; flex-direction: column; gap: 4px;">
                <label style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Lead Source</label>
                <select id="editLeadSource" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: #fff; padding: 8px 10px; border-radius: 6px; font-size: 13px; outline: none; width: 100%;">
                    <option value="Channel Partner" ${item.lead_source === 'Channel Partner' ? 'selected' : ''}>Channel Partner</option>
                    <option value="Website" ${item.lead_source === 'Website' ? 'selected' : ''}>Website</option>
                    <option value="Office" ${item.lead_source === 'Office' ? 'selected' : ''}>Office</option>
                    <option value="Reference" ${item.lead_source === 'Reference' ? 'selected' : ''}>Reference</option>
                </select>
            </div>

            <div style="display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px;">
                <label style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Add CRM Note</label>
                <textarea id="editNewNote" placeholder="Type a follow-up note..." rows="2" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: #fff; padding: 8px 10px; border-radius: 6px; font-size: 13px; outline: none; resize: none; font-family: var(--font-body);"></textarea>
            </div>

            <button id="savePlotEditBtn" class="admin-login-btn" style="background: var(--status-available); color: #fff; border: none; font-weight: 700; width: 100%; margin-top: 10px; padding: 12px; border-radius: 8px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px;">
                <i class="fa-solid fa-save"></i> Save Changes
            </button>
        </div>
    `;

    document.getElementById('cancelEditBtn').addEventListener('click', () => {
        openPlotModal(plotNo);
    });

    document.getElementById('savePlotEditBtn').addEventListener('click', () => {
        savePlotEdits(plotNo);
    });
}

function savePlotEdits(plotNo) {
    const editStatus = document.getElementById('editStatus').value;
    const editSize = document.getElementById('editSize').value.trim();
    const editFacing = document.getElementById('editFacing').value;

    let idx = plotData.findIndex(p => String(p.plot_no) === String(plotNo));
    const existingPlot = idx !== -1 ? plotData[idx] : {};

    // CRM fields
    const editCustomerName = document.getElementById('editCustomerName').value.trim();
    const editCustomerPhone = document.getElementById('editCustomerPhone').value.trim();
    const editCustomerEmail = document.getElementById('editCustomerEmail').value.trim();
    const editLeadSource = document.getElementById('editLeadSource').value;
    const editNewNoteText = document.getElementById('editNewNote').value.trim();

    // Fetch existing notes or initialize
    let crmNotes = [];
    if (idx !== -1 && Array.isArray(plotData[idx].crm_notes)) {
        crmNotes = [...plotData[idx].crm_notes];
    }

    if (editNewNoteText !== '') {
        const now = new Date();
        const dateStr = now.toISOString().slice(0, 10) + ' ' + now.toTimeString().slice(0, 5);
        crmNotes.unshift(`${dateStr} - admin: ${editNewNoteText}`);
    }

    const updatedPlot = {
        plot_no: String(plotNo),
        plot_size: editSize,
        facing: editFacing,
        plot_status: editStatus,
        dim_north: existingPlot.dim_north || '-',
        dim_south: existingPlot.dim_south || '-',
        dim_east: existingPlot.dim_east || '-',
        dim_west: existingPlot.dim_west || '-',
        customer_name: editCustomerName,
        customer_phone: editCustomerPhone,
        customer_email: editCustomerEmail,
        lead_source: editLeadSource,
        crm_notes: crmNotes
    };

    if (idx !== -1) {
        plotData[idx] = updatedPlot;
    } else {
        plotData.push(updatedPlot);
    }

    const storageKey = `aspire_${currentProject}_data`;
    localStorage.setItem(storageKey, JSON.stringify(plotData));

    // Instant Realtime Cloud Database Sync for live customer visibility
    syncRealtimePlotUpdate(currentProject, plotNo, updatedPlot);

    renderPlotDots();
    updateStatistics();
    openPlotModal(plotNo);
}

// ----------------------------------------------------
// Real-world Satellite GIS Map Overlay Functions (Leaflet.js)
// ----------------------------------------------------

function setupSatelliteToggle() {
    let activeViewTransition = null;
    let fallbackViewAnimation = null;
    const selectView = view => {
        const previousView = document.body.dataset.view || (is3DViewActive ? '3d' : isSatelliteActive ? 'satellite' : 'schematic');
        if (view === previousView) return;
        activeViewTransition?.skipTransition();
        fallbackViewAnimation?.cancel();
        const crossfade = location.protocol !== 'file:' && previousView !== '3d' && view !== '3d' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (crossfade && location.protocol !== 'file:' && document.startViewTransition) {
            activeViewTransition = document.startViewTransition(() => applyView(view));
            activeViewTransition.finished.catch(() => {});
        } else {
            applyView(view);
            if (crossfade) {
                const incoming = view === 'satellite' ? document.getElementById('leafletMapContainer') : mapContainer;
                fallbackViewAnimation = incoming?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: 'ease-in-out' });
            }
        }
    };
    const applyView = view => {
        if (view === 'satellite' && typeof L === 'undefined') {
            alert('The satellite map library could not load. Keep the assets folder beside this HTML file and reopen the page.');
            return;
        }
        document.body.dataset.view = view;
        document.body.classList.toggle('immersive-view', view !== 'schematic');
        if (view !== 'schematic') document.getElementById('sidebar')?.classList.remove('show');
        closePlotModal();
        if (window.activateAvatar3View) window.activateAvatar3View(false);
        is3DViewActive = false;
        isSatelliteActive = view === 'satellite';
        const legend = document.getElementById('floatingLegendCard');
        if (legend) legend.style.display = '';
        try {
            toggleSatelliteView();
        } catch (error) {
            console.error('Map view failed to load:', error);
            isSatelliteActive = false;
            document.body.dataset.view = 'schematic';
            document.body.classList.remove('satellite-mode-active', 'immersive-view');
            mapContainer.style.display = 'block';
            document.getElementById('leafletMapContainer').style.display = 'none';
            document.getElementById('btnSchematicView').classList.add('active');
            document.getElementById('btnSatelliteView').classList.remove('active');
            alert('The map could not load. The schematic has been restored. Please reopen the page and retry.');
            return;
        }
        const btn3D = document.getElementById('btn3DView');
        if (btn3D) btn3D.classList.toggle('active', view === '3d');
        if (view === '3d') {
            is3DViewActive = true;
            document.getElementById('btnSchematicView').classList.remove('active');
            document.getElementById('btnSatelliteView').classList.remove('active');
            mapContainer.style.display = 'none';
            document.getElementById('threeMapContainer').style.display = 'block';
            if (mapTip) mapTip.style.display = 'none';
            document.querySelector('.project-name').innerHTML = '<img class="project-wordmark project-logo" src="assets/avatar3-logo-header.png" alt="Avatar 3 by Aspirealty" width="204" height="46">';
            for (const id of ['searchSection', 'filtersSection']) {
                const element = document.getElementById(id);
                if (element) element.style.display = 'none';
            }
            if (window.activateAvatar3View) window.activateAvatar3View(true);
        }
        requestAnimationFrame(() => {
            if (isSatelliteActive && leafletMap) {leafletMap.invalidateSize();fitSatelliteLayout();}
            window.dispatchEvent(new Event('resize'));
            if (view === 'schematic') fitMapToViewport();
        });
    };
    document.getElementById('btnSchematicView')?.addEventListener('click', () => selectView('schematic'));
    document.getElementById('btnSatelliteView')?.addEventListener('click', () => selectView('satellite'));
    document.getElementById('btn3DView')?.addEventListener('click', () => selectView('3d'));
}

let satellitePlotFrame = null;
let satelliteStatusOverlay = null;
let layoutsGroup = null;
let regionalRoadsGroup = null;
let localRoadsGroup = null;
let projectMarkersGroup = null;

function fitSatelliteLayout() {
    if (!leafletMap || !isSatelliteActive) return;
    if (currentProject==='avatar3' && satellitePlotFrame) {
        const small=window.innerWidth<=600;
        let footprint=satellitePlotFrame.bounds;
        const marks=satelliteStatusOverlay?.getElement()?.querySelectorAll('[data-plot]');
        if(marks?.length) {
            const rects=Array.from(marks,element=>element.getBoundingClientRect());
            const left=Math.min(...rects.map(r=>r.left)),right=Math.max(...rects.map(r=>r.right));
            const top=Math.min(...rects.map(r=>r.top)),bottom=Math.max(...rects.map(r=>r.bottom));
            const host=leafletMap.getContainer().getBoundingClientRect();
            const marginX=(right-left)*.12,marginY=(bottom-top)*.06;
            footprint=L.latLngBounds(leafletMap.containerPointToLatLng([left-host.left-marginX,top-host.top-marginY]),leafletMap.containerPointToLatLng([right-host.left+marginX,bottom-host.top+marginY]));
        }
        const shell=document.body.classList.contains('layout-shell');
        const compact=window.innerWidth<=992;
        leafletMap.fitBounds(footprint,{paddingTopLeft:[shell?(compact?12:(document.getElementById('floatingLegendCard')?.classList.contains('collapsed')?186:(document.getElementById('floatingLegendCard')?.getBoundingClientRect().width||224)+36)):(small?12:24),shell?(112):(small?80:40)],paddingBottomRight:[shell?(compact?12:72):(small?12:230),shell?(compact?276:72):24],maxZoom:19,animate:false});
    } else leafletMap.setView(getActiveProjectCenter(),17);
}
function toggleSatelliteView() {
    closePlotModal();
    const btnSchematic = document.getElementById('btnSchematicView');
    const btnSatellite = document.getElementById('btnSatelliteView');
    const leafletContainer = document.getElementById('leafletMapContainer');
    const threeContainer = document.getElementById('threeMapContainer');
    const layerControl = document.getElementById('gisLayerControl');
    const mapControls = document.querySelector('.map-controls');
    const projectNav = document.getElementById('projectNavSection');
    
    if (projectNav) projectNav.style.display = 'block'; // Always show project nav
    
    document.body.classList.toggle('satellite-mode-active', isSatelliteActive);
    
    if (isSatelliteActive) {
        if (btnSchematic) btnSchematic.classList.remove('active');
        if (btnSatellite) btnSatellite.classList.add('active');
        
        // Hide 2D schematic map
        mapContainer.style.display = 'none';

        { // All layouts use the Leaflet satellite map
            if (threeContainer) threeContainer.style.display = 'none';
            if (window.activate3DSatelliteView) {
                window.activate3DSatelliteView(false);
            }
            if (leafletContainer) leafletContainer.style.display = 'block'; const rBtn = document.getElementById('recenterBtn'); if (rBtn) rBtn.style.display = ''; const zCtrl = document.querySelector('.floating-zoom-controls'); if (zCtrl) zCtrl.style.display = '';
            if (layerControl) layerControl.style.display = 'block';
            
            // Initialize Leaflet Map if not done already
            if (!leafletMap) {
                initLeafletMap();
            } else {
                leafletMap.invalidateSize();
                if (miniMap) {
                    miniMap.invalidateSize();
                }
                // Recenter map on active project center
                const loc = getActiveProjectCenter();
                fitSatelliteLayout();
            }
        }
        
        if (mapTip) {
            mapTip.style.display = 'none';
        }
        
        // Immediately hide 2D map filters, search & legend sections in sidebar for Satellite view
        updateSidebarAndHeaderForProject(currentProject);
        
        updateAvatar3SatelliteMask();
    } else {
        if (btnSchematic) btnSchematic.classList.add('active');
        if (btnSatellite) btnSatellite.classList.remove('active');
        
        // Deactivate 3D view and Leaflet
        if (threeContainer) threeContainer.style.display = 'none';
        if (window.activate3DSatelliteView) {
            window.activate3DSatelliteView(false);
        }
        if (leafletContainer) leafletContainer.style.display = 'none';
        if (layerControl) layerControl.style.display = 'none';

        // Show 2D map
        mapContainer.style.display = 'block'; const rBtn2 = document.getElementById('recenterBtn'); if (rBtn2) rBtn2.style.display = ''; const zCtrl2 = document.querySelector('.floating-zoom-controls'); if (zCtrl2) zCtrl2.style.display = '';
        
        // Hide Project Details Card when leaving Satellite View
        const detailsCard = document.getElementById('projectDetailsCard');
        if (detailsCard) detailsCard.style.display = 'none';
        
        if (mapTip) {
            mapTip.style.display = 'flex';
            mapTip.innerHTML = '<i class="fa-solid fa-hand-pointer"></i> Drag to Pan &bull; Scroll or Pinch to Zoom';
        }
        
        // Check active project selector
        const activeProjectBtn = document.querySelector('.project-nav-btn.active');
        let project = document.body.dataset.project || (activeProjectBtn ? activeProjectBtn.dataset.project : 'avatar3');
        currentProject = project;
        
        updateSidebarAndHeaderForProject(currentProject);

        if (currentProject === 'avatar2') {
            changeLayoutImage('avatar2_digi/map_layout.jpg', '1024px', '646px', '1024px', '646px', () => {
                plotData = avatarDataPool.avatar2 || [];
                applyFilters();
                updateStatistics();
            });
        } else if (currentProject === 'avatar1') {
            changeLayoutImage('avatar1_map_layout.jpg', '1024px', '647px', '1024px', '647px', () => {
                plotData = avatarDataPool.avatar1 || [];
                applyFilters();
                updateStatistics();
            });
        } else {
            changeLayoutImage('avatar3_schematic_layout.jpg?v=2', '1024px', '576px', '1024px', '576px', () => {
                plotData = avatarDataPool.avatar3 || [];
                applyFilters();
                updateStatistics();
            });
        }
    }
}

function getActiveProjectCenter() {
    const projectLocations = {
        avatar1: [16.9498389, 78.4960974],
        avatar2: [16.9233266, 78.5325395],
        avatar3: [16.9307952, 78.5382904]
    };
    const activeProjectBtn = document.querySelector('.project-nav-btn.active');
    const project = document.body.dataset.project || (activeProjectBtn ? activeProjectBtn.dataset.project : currentProject);
    return projectLocations[project] || projectLocations.avatar3;
}

let avatar3SatelliteMaskGroup = null;

function updateAvatar3SatelliteMask() {
    // Direct 3D Model is rendered in #threeMapContainer on Satellite View for Avatar 3
}

function initLeafletMap() {
    const loc = getActiveProjectCenter();
    
    leafletMap = L.map('leafletMapContainer', {
        zoomControl: false, // Hiding default zoom to use our custom floating controls
        center: loc,
        zoom: 17,
        maxZoom: 19,
        minZoom: 14,
        zoomSnap: 0.25, // Smooth fine-grain zoom steps
        zoomDelta: 0.5,
        zoomAnimation: true, // Enable butter-smooth 60FPS CSS animation
        fadeAnimation: true, // Smooth tile transitions
        markerZoomAnimation: true,
        inertia: true, // Smooth drag momentum
        inertiaDeceleration: 3000,
        preferCanvas: true, // Hardware GPU Canvas vector rendering
        wheelPxPerZoomLevel: 80 // Liquid-smooth wheel scroll response
    });
    
    // Initialize LayerGroups and add them to map
    layoutsGroup = L.layerGroup().addTo(leafletMap);
    regionalRoadsGroup = L.layerGroup().addTo(leafletMap);
    localRoadsGroup = L.layerGroup().addTo(leafletMap);
    projectMarkersGroup = L.layerGroup().addTo(leafletMap);
    
    // Shared map controls already route satellite zoom to Leaflet.
    
    const fallbackAerial = window.AVATAR3_SATELLITE_FALLBACK;
    if (fallbackAerial) {
        leafletMap.createPane('fallbackAerial');
        leafletMap.getPane('fallbackAerial').style.zIndex = '150';
        L.imageOverlay(fallbackAerial.image, fallbackAerial.bounds, {pane:'fallbackAerial', interactive:false}).addTo(leafletMap);
    }
    const satelliteMessage = document.createElement('div');
    satelliteMessage.className = 'satellite-load-status';
    satelliteMessage.setAttribute('role', 'status');
    satelliteMessage.textContent = 'Loading live satellite imagery…';
    document.getElementById('leafletMapContainer').appendChild(satelliteMessage);
    const satelliteMessageTimer = setTimeout(() => { satelliteMessage.textContent = fallbackAerial ? 'Showing saved satellite imagery; live tiles are still loading.' : 'Satellite imagery is taking longer to load. Check your internet connection.'; }, 8000);
    // Satellite Layer (Esri World Imagery with maxNativeZoom to auto-scale tiles when zooming close)
    const liveSatelliteTiles = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, USDA, USGS, AeroGRID, IGN, and the GIS User Community',
        maxNativeZoom: 18,
        maxZoom: 20,
        keepBuffer: 6, // Preload surrounding satellite tiles for zero-lag panning
        updateWhenIdle: false, // Immediate tile updates
        updateWhenZooming: true // Keep background and overlays strictly in sync during zoom
    }).addTo(leafletMap);

    liveSatelliteTiles.on('tileload', () => { clearTimeout(satelliteMessageTimer); satelliteMessage.hidden = true; });
    liveSatelliteTiles.on('tileerror', () => {
        clearTimeout(satelliteMessageTimer);
        satelliteMessage.hidden = false;
        satelliteMessage.textContent = fallbackAerial ? 'Live imagery unavailable — showing saved satellite imagery.' : 'Satellite imagery could not load. Check your internet connection.';
    });

    // Initialize custom Mini-map Inset (Disabled)
    // setupMiniMap();

    // Setup L.ImageOverlay.Rotated extension (Rotates cleanly around 50% 50% image center)
    if (!L.ImageOverlay.Rotated) {
        L.ImageOverlay.Rotated = L.ImageOverlay.extend({
            options: {
                rotation: 0
            },
            _applyLayoutRotation: function () {
                if (!this._image || !this.options.rotation) return;
                // Leaflet scales from the top-left. Rotate around the image centre
                // using translations instead of changing that zoom pivot.
                this._image.style.transformOrigin = '0 0';
                var halfWidth = parseFloat(this._image.style.width) / 2;
                var halfHeight = parseFloat(this._image.style.height) / 2;
                this._image.style.transform += ' translate(' + halfWidth + 'px,' + halfHeight + 'px) rotate(' +
                    (-this.options.rotation) + 'deg) translate(' + (-halfWidth) + 'px,' + (-halfHeight) + 'px)';
            },
            _reset: function () {
                L.ImageOverlay.prototype._reset.call(this);
                this._applyLayoutRotation();
            },
            _animateZoom: function (e) {
                L.ImageOverlay.prototype._animateZoom.call(this, e);
                this._applyLayoutRotation();
            }
        });

        L.imageOverlay.rotated = function (url, bounds, options) {
            return new L.ImageOverlay.Rotated(url, bounds, options);
        };
    }
    
    function parseKML(kmlText) {
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(kmlText, 'text/xml');
        
        // Helper to parse aabbggrr color string to Leaflet color and opacity
        function parseKmlColor(kmlColorStr) {
            if (!kmlColorStr || kmlColorStr.length !== 8) return { color: '#3b82f6', opacity: 0.85 };
            const aHex = kmlColorStr.substring(0, 2);
            const bHex = kmlColorStr.substring(2, 4);
            const gHex = kmlColorStr.substring(4, 6);
            const rHex = kmlColorStr.substring(6, 8);
            
            const r = parseInt(rHex, 16);
            const g = parseInt(gHex, 16);
            const b = parseInt(bHex, 16);
            const a = parseInt(aHex, 16) / 255;
            
            const hexColor = "#" + 
                r.toString(16).padStart(2, '0') + 
                g.toString(16).padStart(2, '0') + 
                b.toString(16).padStart(2, '0');
            
            return { color: hexColor, opacity: a };
        }

        // Parse KML Styles
        const styles = {};
        const styleMaps = {};
        
        // Extract Style elements
        const styleNodes = xmlDoc.getElementsByTagName('Style');
        for (let i = 0; i < styleNodes.length; i++) {
            const styleNode = styleNodes[i];
            const id = styleNode.getAttribute('id') || styleNode.getAttribute('kml:id');
            if (!id) continue;
            
            const lineStyle = styleNode.getElementsByTagName('LineStyle')[0];
            let colorInfo = null;
            let width = null;
            if (lineStyle) {
                const colorNode = lineStyle.getElementsByTagName('color')[0];
                if (colorNode) colorInfo = parseKmlColor(colorNode.textContent);
                
                const widthNode = lineStyle.getElementsByTagName('width')[0];
                if (widthNode) width = parseFloat(widthNode.textContent);
            }
            styles[id] = {
                color: colorInfo?.color || '#3b82f6',
                opacity: colorInfo !== null ? colorInfo.opacity : 0.85,
                width: width !== null ? width : 3
            };
        }
        
        // Extract gx:CascadingStyle elements
        const cascadingStyleNodes = xmlDoc.getElementsByTagName('gx:CascadingStyle');
        for (let i = 0; i < cascadingStyleNodes.length; i++) {
            const csNode = cascadingStyleNodes[i];
            const id = csNode.getAttribute('kml:id') || csNode.getAttribute('id');
            if (!id) continue;
            
            const styleNode = csNode.getElementsByTagName('Style')[0];
            if (styleNode) {
                const lineStyle = styleNode.getElementsByTagName('LineStyle')[0];
                let colorInfo = null;
                let width = null;
                if (lineStyle) {
                    const colorNode = lineStyle.getElementsByTagName('color')[0];
                    if (colorNode) colorInfo = parseKmlColor(colorNode.textContent);
                    
                    const widthNode = lineStyle.getElementsByTagName('width')[0];
                    if (widthNode) width = parseFloat(widthNode.textContent);
                }
                styles[id] = {
                    color: colorInfo?.color || '#3b82f6',
                    opacity: colorInfo !== null ? colorInfo.opacity : 0.85,
                    width: width !== null ? width : 3
                };
            }
        }
        
        // Extract StyleMap elements
        const styleMapNodes = xmlDoc.getElementsByTagName('StyleMap');
        for (let i = 0; i < styleMapNodes.length; i++) {
            const styleMapNode = styleMapNodes[i];
            const id = styleMapNode.getAttribute('id') || styleMapNode.getAttribute('kml:id');
            if (!id) continue;
            
            const pairs = styleMapNode.getElementsByTagName('Pair');
            for (let j = 0; j < pairs.length; j++) {
                const key = pairs[j].getElementsByTagName('key')[0]?.textContent;
                if (key === 'normal') {
                    let styleUrl = pairs[j].getElementsByTagName('styleUrl')[0]?.textContent || '';
                    if (styleUrl.startsWith('#')) styleUrl = styleUrl.substring(1);
                    styleMaps[id] = styleUrl;
                }
            }
        }

        function getPlacemarkStyle(pmNode) {
            let styleUrl = pmNode.getElementsByTagName('styleUrl')[0]?.textContent || '';
            if (styleUrl.startsWith('#')) styleUrl = styleUrl.substring(1);
            
            // Resolve StyleMap to Style ID
            if (styleMaps[styleUrl]) {
                styleUrl = styleMaps[styleUrl];
            }
            
            const resolved = styles[styleUrl];
            return {
                color: resolved?.color || '#3b82f6',
                opacity: resolved !== undefined ? resolved.opacity : 0.85,
                width: resolved?.width || 3
            };
        }
        
        // Parse GroundOverlays
        const groundOverlays = xmlDoc.getElementsByTagName('GroundOverlay');
        for (let i = 0; i < groundOverlays.length; i++) {
            const overlayNode = groundOverlays[i];
            const name = overlayNode.getElementsByTagName('name')[0]?.textContent || 'Layout Overlay';
            const originalHref = overlayNode.getElementsByTagName('href')[0]?.textContent || '';
            const suppliedAvatar3 = originalHref.endsWith('Avatar3,Layout-3.png');
            const digitalAvatar3 = originalHref.endsWith('avatar_3_layout-removebg-preview.png');
            const href = digitalAvatar3 ? (location.protocol === 'file:' && window.AVATAR3_LAYOUT_SVG_DATA ? window.AVATAR3_LAYOUT_SVG_DATA : 'avatar3_satellite_overlay-park1.svg') : originalHref;
            const latLonBox = overlayNode.getElementsByTagName('LatLonBox')[0];
            const visibilityNode = overlayNode.getElementsByTagName('visibility')[0];
            const isVisible = visibilityNode ? visibilityNode.textContent !== '0' : true;
            
            // Only add GroundOverlays that are visible by default
            if (latLonBox && href && isVisible) {
                const isAvatar3 = suppliedAvatar3 || href.includes('avatar_3') || name.toLowerCase().includes('avatar 3') || name.toLowerCase().includes('avatar3');

                const north = parseFloat(latLonBox.getElementsByTagName('north')[0]?.textContent || '0');
                const south = parseFloat(latLonBox.getElementsByTagName('south')[0]?.textContent || '0');
                const east = parseFloat(latLonBox.getElementsByTagName('east')[0]?.textContent || '0');
                const west = parseFloat(latLonBox.getElementsByTagName('west')[0]?.textContent || '0');
                const rotationNode = latLonBox.getElementsByTagName('rotation')[0];
                const rotation = rotationNode ? parseFloat(rotationNode.textContent) : 0;
                
                const bounds = [[south, west], [north, east]];
                
                // Parse custom overlay color/opacity tint
                const colorNode = overlayNode.getElementsByTagName('color')[0];
                let overlayOpacity = isAvatar3 ? 0.95 : 0.85;
                if (colorNode) {
                    const parsedColor = parseKmlColor(colorNode.textContent);
                    overlayOpacity = parsedColor.opacity;
                }

                let leafletOverlay;
                if (rotation && Math.abs(rotation) > 0.001) {
                    leafletOverlay = L.imageOverlay.rotated(href, bounds, {
                        rotation: rotation,
                        opacity: overlayOpacity,
                        interactive: isAvatar3
                    });
                } else {
                    leafletOverlay = L.imageOverlay(href, bounds, {
                        opacity: overlayOpacity,
                        interactive: isAvatar3
                    });
                }
                layoutsGroup.addLayer(leafletOverlay);
                if(digitalAvatar3 || suppliedAvatar3) {
                    satellitePlotFrame={bounds,rotation};
                    requestAnimationFrame(fitSatelliteLayout);
                    refreshLeafletMarkers();
                    // Keep the registered footprint; source detail comes from the high-res image.
                    const image=leafletOverlay.getElement();
                    if(digitalAvatar3 && image && location.protocol !== 'file:') {
                        image.style.maskImage=image.style.webkitMaskImage=`url("${originalHref}")`;
                        image.style.maskSize=image.style.webkitMaskSize='100% 100%';
                        image.style.maskRepeat=image.style.webkitMaskRepeat='no-repeat';
                    }
                }

            }
        }
        
        // Helper to determine parent folder
        function getParentFolderName(node) {
            let parent = node.parentNode;
            while (parent && parent.nodeName !== 'Folder' && parent.nodeName !== 'Document' && parent.nodeName !== 'kml') {
                parent = parent.parentNode;
            }
            return parent && parent.nodeName === 'Folder' ? parent.getElementsByTagName('name')[0]?.textContent : '';
        }
        
        // Parse coordinates string
        function parseCoordinates(coordsText) {
            const points = [];
            const coordsArray = coordsText.trim().split(/\s+/);
            for (const coordStr of coordsArray) {
                if (!coordStr) continue;
                const parts = coordStr.split(',');
                if (parts.length >= 2) {
                    const lng = parseFloat(parts[0]);
                    const lat = parseFloat(parts[1]);
                    if (!isNaN(lat) && !isNaN(lng)) {
                        points.push([lat, lng]);
                    }
                }
            }
            return points;
        }
        
        // Customize marker icons
        function createProjectMarkerIcon(name) {
            return L.divIcon({
                className: 'custom-gis-marker',
                html: `
                    <div class="gis-marker-pulse"></div>
                    <div class="gis-marker-dot"></div>
                    <div class="gis-marker-label">${name}</div>
                `,
                iconSize: [20, 20],
                iconAnchor: [10, 10]
            });
        }
        
        // Parse Placemarks
        const placemarks = xmlDoc.getElementsByTagName('Placemark');
        for (let i = 0; i < placemarks.length; i++) {
            const pmNode = placemarks[i];
            const name = pmNode.getElementsByTagName('name')[0]?.textContent || 'Feature';
            const folderName = getParentFolderName(pmNode) || '';
            
            // LineString (Roads)
            const lineString = pmNode.getElementsByTagName('LineString')[0];
            if (lineString) {
                // Suppress bare SVG line for Avatar 3 - replaced by the 3D digital layout overlay
                if (name.trim().toLowerCase() === 'avatar 3' || name.trim().toLowerCase() === 'avatar3') {
                    continue;
                }
                const coordsText = lineString.getElementsByTagName('coordinates')[0]?.textContent || '';
                const coords = parseCoordinates(coordsText);
                if (coords.length > 0) {
                    const isRegional = folderName.includes('RRR') || folderName.includes('ORR') || name.toLowerCase().includes('orr') || name.toLowerCase().includes('rrr') || name.toLowerCase().includes('highway');
                    const styleInfo = getPlacemarkStyle(pmNode);
                    
                    const polyline = L.polyline(coords, {
                        color: styleInfo.color,
                        weight: styleInfo.width,
                        opacity: styleInfo.opacity
                    });
                    
                    if (isRegional) {
                        polyline.bindTooltip(name, {
                            permanent: true,
                            direction: 'center',
                            className: 'road-label'
                        });
                        regionalRoadsGroup.addLayer(polyline);
                    } else {
                        polyline.bindTooltip(name, {
                            sticky: true,
                            className: 'road-label-local'
                        });
                        localRoadsGroup.addLayer(polyline);
                    }
                }
            }
            
            // Point (Markers parsed from KML - skipped to use exact single project markers)
            const point = pmNode.getElementsByTagName('Point')[0];
            if (point) {
                // Completely ignore any Avatar 3 point marker or duplicate KML point markers
                continue;
            }
        }
    }
    
    // Parse doc.kml file with local fallback to support offline/local file loads
    if (location.protocol === 'file:' && typeof docKmlContent !== 'undefined') {
        Promise.resolve().then(() => parseKML(docKmlContent)).catch(error => {
            console.error('Satellite layout overlay failed:', error);
            satelliteMessage.hidden = false;
            satelliteMessage.textContent = 'Satellite background loaded, but plot overlay failed. Reopen the page and retry.';
        });
    } else {
    fetch('doc.kml')
        .then(response => {
            if (!response.ok) throw new Error('Failed to load KML file');
            return response.text();
        })
        .then(kmlText => {
            parseKML(kmlText);
        })
        .catch(err => {
            console.warn('CORS or network error. Falling back to local docKmlContent:', err);
            if (typeof docKmlContent !== 'undefined') {
                parseKML(docKmlContent);
            } else {
                console.error('Local docKmlContent fallback not found.');
            }
        });
    }
        
    function renderDefaultProjectMarkers() {
        if (!projectMarkersGroup) return;
        projectMarkersGroup.clearLayers();
        
        const markers = [
            { name: 'Aspirealty Avatar 1', loc: [16.948861, 78.497542], projectKey: 'avatar1' },
            { name: 'Aspirealty Avatar 2', loc: [16.925321, 78.532087], projectKey: 'avatar2' }
            // Avatar 3 marker omitted as per user request (covered by Coming Soon card)
        ];
        
        markers.forEach(item => {
            const markerIcon = L.divIcon({
                className: 'custom-gis-marker',
                html: `
                    <div class="gis-marker-wrapper" onclick="event.stopPropagation(); document.querySelector('.project-nav-btn[data-project=\\'${item.projectKey}\\']')?.click()">
                        <div class="gis-marker-dot"></div>
                        <span class="gis-marker-label">${item.name}</span>
                    </div>
                `,
                iconSize: [180, 36],
                iconAnchor: [90, 18]
            });
            
            const m = L.marker(item.loc, { icon: markerIcon });
            projectMarkersGroup.addLayer(m);
        });
    }

    renderDefaultProjectMarkers();

    // Setup Layer Checkbox Handlers
    setupLayerToggles();

    // Update Avatar 3 Coming Soon mask overlay on satellite map
    updateAvatar3SatelliteMask();
}

function setupLayerToggles() {
    const toggles = [
        { id: 'toggleLayouts', group: layoutsGroup },
        { id: 'toggleRegionalRoads', group: regionalRoadsGroup },
        { id: 'toggleLocalRoads', group: localRoadsGroup },
        { id: 'toggleProjectMarkers', group: projectMarkersGroup }
    ];
    
    toggles.forEach(t => {
        const checkbox = document.getElementById(t.id);
        if (checkbox) {
            // Synchronize initial state
            if (checkbox.checked) {
                t.group.addTo(leafletMap);
            } else {
                leafletMap.removeLayer(t.group);
            }
            
            checkbox.addEventListener('change', (e) => {
                if (e.target.checked) {
                    t.group.addTo(leafletMap);
                } else {
                    leafletMap.removeLayer(t.group);
                }
            });
        }
    });
}

function refreshLeafletMarkers() {
    if (!satellitePlotFrame || !layoutsGroup) return;
    const palette = {AVAILABLE:'#1E8A4C', SOLD:'#C62F2F', BOOKED:'#C62F2F', MORTGAGE:'#7A3FC4', MORTAGAGE:'#7A3FC4', HOLD:'#B45309', REGISTERED:'#475569', RESALE:'#0369A1'};
    const coords = avatarCoordsPool.avatar3 || {};
    const marks = (avatarDataPool.avatar3 || []).map(plot => {
        const c=coords[plot.plot_no]; if(!c) return '';
        // Register schematic plot centers to the supplied KMZ artwork (2500-wide SVG).
        const x = (211 + (c.left - 560.5) * 0.417) * 2.5;
        const y = (41 + (c.top - 160.034) * 0.372) * 2.5;
        const status=String(plot.plot_status).toUpperCase(), color=palette[status] || '#475569';
        const square=status==='MORTGAGE'||status==='MORTAGAGE'||status==='HOLD';
        const shape=square ? `<rect x="${x-13}" y="${y-13}" width="26" height="26" rx="4"/>` : `<circle cx="${x}" cy="${y}" r="13"/>`;
        return `<g data-plot="${Number(plot.plot_no)}"><circle cx="${x}" cy="${y}" r="20" fill="transparent"/><g fill="${color}" stroke="white" stroke-width="1.5">${shape}</g><text x="${x}" y="${y}" dominant-baseline="central" text-anchor="middle" fill="white" font-family="Arial" font-weight="700" font-size="${String(plot.plot_no).length===3?13:15}">${Number(plot.plot_no)}</text></g>`;
    }).join('');
    if(satelliteStatusOverlay) layoutsGroup.removeLayer(satelliteStatusOverlay);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 2500 1406');svg.setAttribute('preserveAspectRatio','none');svg.innerHTML=marks;
    svg.style.pointerEvents='none';
    svg.querySelectorAll('[data-plot]').forEach(group=>{
        const plotNo=group.dataset.plot;
        const isClubhouse=isAvatar3ClubhousePlot(plotNo);
        group.style.pointerEvents='all';group.style.cursor=isClubhouse?'default':'pointer';
        group.addEventListener('mousemove',event=>showPlotHoverTooltip(event,plotNo));
        group.addEventListener('mouseleave',hidePlotHoverTooltip);
        group.addEventListener('click',event=>{L.DomEvent.stopPropagation(event);hidePlotHoverTooltip();if(isClubhouse)return;openPlotModal(plotNo);});
    });
    const {bounds,rotation}=satellitePlotFrame;
    const RotatedSvg=L.SVGOverlay.extend({_applyLayoutRotation:L.ImageOverlay.Rotated.prototype._applyLayoutRotation,_reset:L.ImageOverlay.Rotated.prototype._reset,_animateZoom:L.ImageOverlay.Rotated.prototype._animateZoom});
    satelliteStatusOverlay=new RotatedSvg(svg,bounds,{rotation,interactive:true});
    layoutsGroup.addLayer(satelliteStatusOverlay);
    applySmartFinderHighlights();
}

function applyLeafletMarkerFilters(marker, el) {
    // No-op since markers rendering is disabled in Satellite View.
    return;
}

function updateSidebarAndHeaderForProject(project) {
    if (isAdminLoggedIn) {
        updateSimulatedLocks();
    }
    const searchSection = document.getElementById('searchSection');
    const filtersSection = document.getElementById('filtersSection');
    const legendSection = document.getElementById('legendSection');
    const sidebarEmiSection = document.getElementById('sidebarEmiSection');
    const sidebarComingSoonSection = document.getElementById('sidebarComingSoonSection');
    const headerStats = document.querySelector('.header-stats');
    const approvedBadge = document.querySelector('.approved-badge');
    const projectNameEl = document.querySelector('.project-name');
    const comingSoonOverlay = document.getElementById('comingSoonOverlay');
    
    if (project === 'avatar3') {
        // Avatar 3 Active state with 3D model
        if (searchSection) searchSection.style.display = 'block';
        if (filtersSection) filtersSection.style.display = 'block';
        if (legendSection) legendSection.style.display = 'block';
        if (sidebarEmiSection) sidebarEmiSection.style.display = 'block';
        if (headerStats) headerStats.style.display = 'flex';
        if (sidebarComingSoonSection) sidebarComingSoonSection.style.display = 'none';
        if (approvedBadge) {
            approvedBadge.style.display = 'inline-flex';
            approvedBadge.innerHTML = '<i class="fa-solid fa-cube" style="color: #c084fc;"></i> DTCP Approved';
        }
        if (projectNameEl) {
            projectNameEl.innerHTML = '<img class="project-wordmark project-logo" src="assets/avatar3-logo-header.png" alt="Avatar 3 by Aspirealty" width="204" height="46">';
        }
        if (comingSoonOverlay) {
            comingSoonOverlay.style.display = 'none';
        }
        if (mapContainer) {
            mapContainer.classList.remove('blurred-layout');
        }
        const sidebarRateInput = document.getElementById('sidebarEmiRateRange');
        if (sidebarRateInput) {
            sidebarRateInput.value = 16499;
            if (typeof window.updateSidebarEmi === 'function') window.updateSidebarEmi();
        }
    } else if (!isSatelliteActive && (project === 'avatar2' || project === 'avatar1')) {
        if (searchSection) searchSection.style.display = 'block';
        if (filtersSection) filtersSection.style.display = 'block';
        if (legendSection) legendSection.style.display = 'block';
        if (sidebarEmiSection) sidebarEmiSection.style.display = 'block';
        if (headerStats) headerStats.style.display = 'flex';
        if (sidebarComingSoonSection) sidebarComingSoonSection.style.display = 'none';
        if (comingSoonOverlay) comingSoonOverlay.style.display = 'none';
        if (mapContainer) mapContainer.classList.remove('blurred-layout');
        if (approvedBadge) approvedBadge.style.display = 'inline-flex';
        if (projectNameEl) {
            if (project === 'avatar2') projectNameEl.textContent = 'Layout View (Avatar 2)';
            else projectNameEl.textContent = 'Layout View (Avatar 1)';
        }
        if (approvedBadge) {
            if (project === 'avatar2') {
                approvedBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> DTCP Approved 28/2025/h &nbsp;|&nbsp; RERA Approved Po2400009896';
            } else {
                approvedBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> DTCP Approved 224/2023/h &nbsp;|&nbsp; RERA Approved po2400007808';
            }
        }
        const sidebarRateInput = document.getElementById('sidebarEmiRateRange');
        if (sidebarRateInput) {
            sidebarRateInput.value = project === 'avatar1' ? 14499 : 15499;
            if (typeof window.updateSidebarEmi === 'function') window.updateSidebarEmi();
        }
    } else {
        if (searchSection) searchSection.style.display = document.body.classList.contains('layout-shell') ? 'block' : 'none';
        if (filtersSection) filtersSection.style.display = document.body.classList.contains('layout-shell') ? 'block' : 'none';
        if (legendSection) legendSection.style.display = 'none';
        if (sidebarEmiSection) sidebarEmiSection.style.display = 'none';
        if (headerStats) headerStats.style.display = 'none';
        if (sidebarComingSoonSection) sidebarComingSoonSection.style.display = 'none';
        if (comingSoonOverlay) comingSoonOverlay.style.display = 'none';
        if (mapContainer) mapContainer.classList.remove('blurred-layout');
        if (approvedBadge) approvedBadge.style.display = 'none';
        if (projectNameEl) {
            if (project === 'avatar1') projectNameEl.textContent = 'Avatar 1';
            else if (project === 'avatar2') projectNameEl.textContent = 'Avatar 2';
            else projectNameEl.textContent = 'Avatar 3 (Coming Soon)';
        }
    }
}

function changeLayoutImage(newSrc, containerWidth, containerHeight, imageWidth, imageHeight, onBeforeLoad) {
    const loader = document.getElementById('layoutLoader');
    
    // Smoothly scale down & fade out current layout
    if (loader) loader.classList.add('active');
    mapImage.classList.add('loading-layout');
    plotsOverlay.classList.add('loading-layout');
    
    // Check if the image source is actually changing.
    const cleanSrc = newSrc.split('?')[0];
    const currentCleanPath = mapImage.src.split('?')[0];
    const currentCleanSrc = currentCleanPath.substring(currentCleanPath.length - cleanSrc.length);
    
    let isTransitioned = false;
    const transitionDone = () => {
        if (isTransitioned) return;
        isTransitioned = true;
        
        // Update dimensions before rendering dots so they place correctly
        mapContainer.style.width = containerWidth;
        mapContainer.style.height = containerHeight;
        mapImage.style.width = imageWidth;
        mapImage.style.height = imageHeight;
        
        if (onBeforeLoad) onBeforeLoad();
        
        // Render dots and auto-fit to viewport
        renderPlotDots();
        fitMapToViewport();
        
        // Smoothly scale in & fade back in
        setTimeout(() => {
            mapImage.classList.remove('loading-layout');
            plotsOverlay.classList.remove('loading-layout');
            if (loader) loader.classList.remove('active');
        }, 100);
    };
    
    if (currentCleanSrc === cleanSrc && mapImage.complete) {
        setTimeout(transitionDone, 150);
        return;
    }
    
    // Hook load event
    const handleLoad = () => {
        mapImage.removeEventListener('load', handleLoad);
        mapImage.removeEventListener('error', handleError);
        transitionDone();
    };
    
    const handleError = () => {
        mapImage.removeEventListener('load', handleLoad);
        mapImage.removeEventListener('error', handleError);
        console.warn('Failed to load image:', newSrc);
        transitionDone(); // Proceed anyway to not block UI forever
    };
    
    mapImage.addEventListener('load', handleLoad);
    mapImage.addEventListener('error', handleError);
    
    // Change source
    mapImage.src = newSrc;
}

function setupProjectNavigation() {
    const projectLocations = {
        avatar1: [16.9498389, 78.4960974],
        avatar2: [16.9233266, 78.5325395],
        avatar3: [16.9307952, 78.5382904]
    };

    const navButtons = document.querySelectorAll('.project-nav-btn');

    navButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (btn.getAttribute('href')) {
                e.preventDefault();
                window.location.assign(btn.href);
                return;
            }
            closePlotModal();
            const project = btn.dataset.project;

            // Update active states for the nav buttons
            navButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            currentProject = project;

            // Reset active mapper plot to 1 when project changes
            activeMapperPlot = 1;
            if (typeof mapperActivePlot !== 'undefined' && mapperActivePlot) {
                mapperActivePlot.value = 1;
            }
            if (isMapperMode) {
                renderMapperPlotList();
                highlightActiveMapperButton();
            }

            // Update sidebar & header views based on project
            updateSidebarAndHeaderForProject(project);
            
            // Display Project Details Card on Map view
            showProjectDetailsCard(project);

            // Update Satellite view Coming Soon overlay mask if active
            updateAvatar3SatelliteMask();

            // Simultaneously update dataset, filters, search & statistics
            plotData = avatarDataPool[project] || [];
            activeSearchPlot = null;
            if (searchInput) searchInput.value = '';
            if (searchClearBtn) searchClearBtn.style.display = 'none';
            if (searchSuggestions) searchSuggestions.style.display = 'none';
            applyFilters();
            updateStatistics();

            // Show the satellite map for every project
            if (isSatelliteActive) {
                const leafletContainer = document.getElementById('leafletMapContainer');
                const threeContainer = document.getElementById('threeMapContainer');
                const layerControl = document.getElementById('gisLayerControl');

                { // All projects share the satellite map
                    if (threeContainer) threeContainer.style.display = 'none';
                    if (window.activate3DSatelliteView) {
                        window.activate3DSatelliteView(false);
                    }
                    if (leafletContainer) leafletContainer.style.display = 'block';
                    if (layerControl) layerControl.style.display = 'block';
                    if (leafletMap) {
                        leafletMap.invalidateSize();
                        leafletMap.flyTo(projectLocations[project], 17, { duration: 1.2 });
                    }
                }
            }

            // Simultaneously update Schematic 2D layout image & background dots
            if (project === 'avatar1') {
                changeLayoutImage('avatar1_map_layout.jpg', '1024px', '647px', '1024px', '647px');
            } else if (project === 'avatar2') {
                changeLayoutImage('avatar2_digi/map_layout.jpg', '1024px', '646px', '1024px', '646px');
            } else if (project === 'avatar3') {
                changeLayoutImage('avatar3_schematic_layout.jpg?v=2', '1024px', '576px', '1024px', '576px');
            }
        });
    });

    // Close details card button listener
    const closeBtn = document.getElementById('projDetailsCloseBtn');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            const card = document.getElementById('projectDetailsCard');
            if (card) card.style.display = 'none';
        });
    }
}

function showProjectDetailsCard(project) {
    const card = document.getElementById('projectDetailsCard');
    const titleEl = document.getElementById('projDetailsTitle');
    const locationEl = document.getElementById('projDetailsLocation');
    const areaEl = document.getElementById('projDetailsArea');
    const plotsEl = document.getElementById('projDetailsPlots');
    const lpEl = document.getElementById('projDetailsLP');
    const statusEl = document.getElementById('projDetailsStatus');
    const highlightsEl = document.getElementById('projDetailsHighlights');
    
    if (!card) return;
    
    // Hide details card when not in Satellite view
    if (!isSatelliteActive) {
        card.style.display = 'none';
        return;
    }
    
    const info = projectMetadata[project];
    if (!info) {
        card.style.display = 'none';
        return;
    }
    
    titleEl.textContent = info.title;
    locationEl.textContent = info.location;
    areaEl.textContent = info.area;
    plotsEl.textContent = info.plots;
    lpEl.textContent = info.lpNumber;
    statusEl.textContent = info.status;
    
    // Build highlights list
    highlightsEl.innerHTML = '';
    info.highlights.forEach(highlight => {
        const li = document.createElement('li');
        li.textContent = highlight;
        highlightsEl.appendChild(li);
    });
    
    card.style.display = 'block';
}

function setupMiniMap() {
    const MiniMapControl = L.Control.extend({
        options: {
            position: 'bottomleft'
        },
        onAdd: function (map) {
            const container = L.DomUtil.create('div', 'leaflet-control-minimap');
            container.id = 'miniMapContainer';
            container.style.width = '140px';
            container.style.height = '100px';
            
            // Prevent map dragging/zooming propagation
            L.DomEvent.disableClickPropagation(container);
            
            return container;
        }
    });

    leafletMap.addControl(new MiniMapControl());

    // Create the Leaflet map inside the container
    miniMap = L.map('miniMapContainer', {
        attributionControl: false,
        zoomControl: false,
        dragging: false,
        touchZoom: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        boxZoom: false
    });

    // Add Esri Satellite tiles to the mini-map
    const liveSatelliteTiles = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 21
    }).addTo(miniMap);

    // Bounding viewport rectangle
    miniMapRect = L.rectangle(leafletMap.getBounds(), {
        color: '#ef4444',
        weight: 1.5,
        fillColor: '#ef4444',
        fillOpacity: 0.15,
        interactive: false,
        className: 'minimap-viewport-rect'
    }).addTo(miniMap);

    // Sync function
    function syncMiniMap() {
        if (!miniMap || !miniMapRect || !leafletMap) return;
        const center = leafletMap.getCenter();
        const mainZoom = leafletMap.getZoom();
        const miniZoom = Math.max(9, Math.min(14, mainZoom - 5));
        
        miniMap.setView(center, miniZoom);
        miniMapRect.setBounds(leafletMap.getBounds());
    }

    // Bind event listeners
    leafletMap.on('move', syncMiniMap);
    leafletMap.on('zoomend', syncMiniMap);

    // Initial sync
    syncMiniMap();
}

function setupInterestModal() {
    const csInterestBtn = document.getElementById('csInterestBtn');
    const sidebarInterestBtn = document.getElementById('sidebarInterestBtn');
    const interestModalBackdrop = document.getElementById('interestModalBackdrop');
    const interestModalCloseBtn = document.getElementById('interestModalCloseBtn');
    const interestForm = document.getElementById('interestForm');
    const interestSuccess = document.getElementById('interestSuccess');

    function openInterestModal() {
        if (interestModalBackdrop) {
            interestModalBackdrop.classList.add('active');
            if (interestSuccess) interestSuccess.style.display = 'none';
        }
    }

    function closeInterestModal() {
        if (interestModalBackdrop) {
            interestModalBackdrop.classList.remove('active');
        }
    }

    if (csInterestBtn) csInterestBtn.addEventListener('click', openInterestModal);
    if (sidebarInterestBtn) sidebarInterestBtn.addEventListener('click', openInterestModal);
    if (interestModalCloseBtn) interestModalCloseBtn.addEventListener('click', closeInterestModal);
    if (interestModalBackdrop) {
        interestModalBackdrop.addEventListener('click', (e) => {
            if (e.target === interestModalBackdrop) closeInterestModal();
        });
    }

    if (interestForm) {
        interestForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const name = document.getElementById('interestName').value;
            const phone = document.getElementById('interestPhone').value;
            const facing = document.getElementById('interestFacing').value;
            
            console.log('Avatar 3 Pre-Launch Interest Submitted:', { name, phone, facing, timestamp: new Date().toISOString() });
            
            if (interestSuccess) {
                interestSuccess.style.display = 'block';
                interestSuccess.innerHTML = `<i class="fa-solid fa-circle-check"></i> Thank you ${name}! Your pre-launch interest for ${facing} facing plots has been received.`;
            }
            
            setTimeout(() => {
                interestForm.reset();
                closeInterestModal();
            }, 2500);
        });
    }
}

function setupSiteVisitBooking() {
    const floatBtn = document.getElementById('floatingSiteVisitBtn');
    const backdrop = document.getElementById('siteVisitModalBackdrop');
    const closeBtn = document.getElementById('siteVisitCloseBtn');
    const form = document.getElementById('siteVisitForm');
    const successMsg = document.getElementById('visitSuccessMsg');

    if (floatBtn && backdrop) {
        floatBtn.addEventListener('click', () => {
            const preferences=document.getElementById('visitPreferences');
            if (preferences && selectedVisitPlot?.project===currentProject) {
                const plot=plotData.find(item=>String(item.plot_no)===selectedVisitPlot.plotNo);
                if(plot) {
                    const previous=preferences.dataset.selectedPlotLine;
                    let manual=preferences.value;
                    if(previous) manual=manual.split('\n').filter(line=>line!==previous).join('\n').trim();
                    const line='Preferred plot: #'+plot.plot_no+(plot.facing?' ('+plot.facing+' facing)':'');
                    preferences.value=line+(manual?'\n'+manual:'');
                    preferences.dataset.selectedPlotLine=line;
                    const optional=preferences.closest('details');if(optional) optional.open=true;
                }
            }
            closePlotModal();
            backdrop.classList.add('show');
            const dateInput = document.getElementById('visitDate');
            if (dateInput) {
                const today = new Date().toISOString().split('T')[0];
                dateInput.min = today;
                if (!dateInput.value) dateInput.value = today;
            }
        });
    }

    if (closeBtn && backdrop) {
        closeBtn.addEventListener('click', () => {
            backdrop.classList.remove('show');
        });
    }

    if (backdrop) {
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) backdrop.classList.remove('show');
        });
    }

    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const project = 'Aspirealty Avatar 3';
            const date = document.getElementById('visitDate')?.value;
            const name = document.getElementById('visitName')?.value;
            const phone = document.getElementById('visitPhone')?.value;
            const preferences = document.getElementById('visitPreferences')?.value?.trim();
            const cab = true;

            // Construct formatted WhatsApp message for instant sales notification
            const cabText = cab ? 'YES (AC Cab Pick-up Required)' : 'NO (Self-Travel)';
            const preferencesText = preferences ? `\n• *Preferences:* ${preferences}` : '';
            const waMessage = 
`🚗 *NEW SITE VISIT BOOKING REQUEST* 🚗
------------------------------------
• *Project:* ${project}
• *Visit Date:* ${date}
• *Customer Name:* ${name}
• *Phone Number:* ${phone}${preferencesText}
• *Cab Pick-up:* ${cabText}
------------------------------------
_Sent via Aspirealty Interactive Viewer_`;

            // Official Sales WhatsApp number (9100091540)
            const salesNumber = (typeof COMPANY_SALES_WHATSAPP !== 'undefined') ? COMPANY_SALES_WHATSAPP : '919100091540';
            const encodedMsg = encodeURIComponent(waMessage);
            const whatsappUrl = `https://api.whatsapp.com/send?phone=${salesNumber}&text=${encodedMsg}`;

            console.log('Site visit request prepared.');

            if (successMsg) {
                successMsg.style.display = 'block';
                successMsg.innerHTML = `<i class="fa-solid fa-circle-check"></i> Opening WhatsApp. Send the message to request your visit; the sales team will confirm availability.`;
            }

            // Open WhatsApp to send instant alert to sales team
            setTimeout(() => {
                window.open(whatsappUrl, '_blank');
            }, 600);

            setTimeout(() => {
                if (successMsg) successMsg.style.display = 'none';
                if (backdrop) backdrop.classList.remove('show');
                form.reset();
            }, 3500);
        });
    }
}

function setupSidebarEmiCalculator() {
    function updateSidebarEmi() {
        const area = parseFloat(document.getElementById('sidebarEmiAreaRange')?.value) || 200;
        const rate = parseFloat(document.getElementById('sidebarEmiRateRange')?.value) || 15000;
        const downPct = parseFloat(document.getElementById('sidebarEmiDownRange')?.value) || 20;
        const rateAnnual = parseFloat(document.getElementById('sidebarEmiInterestRange')?.value) || 8.5;
        const tenureYears = parseInt(document.getElementById('sidebarEmiTenureRange')?.value) || 15;

        if (document.getElementById('sidebarEmiAreaVal')) document.getElementById('sidebarEmiAreaVal').textContent = area + ' Sq.Yds';
        if (document.getElementById('sidebarEmiRateVal')) document.getElementById('sidebarEmiRateVal').textContent = '₹ ' + rate.toLocaleString('en-IN');
        if (document.getElementById('sidebarEmiDownVal')) document.getElementById('sidebarEmiDownVal').textContent = downPct + '%';
        if (document.getElementById('sidebarEmiInterestVal')) document.getElementById('sidebarEmiInterestVal').textContent = rateAnnual + '%';
        if (document.getElementById('sidebarEmiTenureVal')) document.getElementById('sidebarEmiTenureVal').textContent = tenureYears + ' Yrs';

        const totalCost = area * rate;
        const principal = totalCost * (1 - (downPct / 100));
        const r = (rateAnnual / 12) / 100;
        const n = tenureYears * 12;

        let emi = 0;
        if (r > 0 && n > 0) {
            emi = (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
        }

        const emiDisplay = document.getElementById('sidebarEmiMonthlyVal');
        if (emiDisplay) {
            emiDisplay.textContent = '₹ ' + Math.round(emi).toLocaleString('en-IN') + ' / mo';
        }
    }
    window.updateSidebarEmi = updateSidebarEmi;

    ['sidebarEmiAreaRange', 'sidebarEmiRateRange', 'sidebarEmiDownRange', 'sidebarEmiInterestRange', 'sidebarEmiTenureRange'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', updateSidebarEmi);
    });

    updateSidebarEmi();
}

let mapTipTimer = null;
function setupMapTipTimer() {
    const tipEl = document.getElementById('mapTip');
    if (!tipEl) return;
    
    tipEl.style.display = 'flex';
    tipEl.style.opacity = '1';
    
    if (mapTipTimer) clearTimeout(mapTipTimer);
    mapTipTimer = setTimeout(() => {
        tipEl.style.transition = 'opacity 0.6s ease, transform 0.6s ease';
        tipEl.style.opacity = '0';
        tipEl.style.transform = 'translate(-50%, 10px)';
        setTimeout(() => {
            tipEl.style.display = 'none';
        }, 600);
    }, 10000); // Display tips banner for 10 seconds, then auto-disappear
}

// ----------------------------------------------------
// Smart Plot Finder Quiz Handler
// ----------------------------------------------------
let smartFinderCriteria=null;
function matchesSmartFinder(plot, criteria, project) {
    if (project === 'avatar3' && String(plot?.plot_no).trim() === '6') return false;
    const status=String(plot.plot_status || '').toUpperCase().trim();
    const facing=String(plot.facing || '').trim().toLowerCase();
    const size=parseFloat(String(plot.plot_size || '').replace(/[^0-9.]/g,''));
    const statusMatch=criteria.status!=='AVAILABLE' || status==='AVAILABLE' || (project==='avatar3' && ['MORTGAGE','MORTAGAGE','RESALE'].includes(status));
    const sizeMatch=criteria.size==='all' || (criteria.size==='150-200' && size>=150 && size<=200) || (criteria.size==='201-300' && size>200 && size<=300) || (criteria.size==='301+' && size>300);
    const facingMatch=criteria.facing==='all' || (criteria.facing==='East' && facing.includes('east')) || (criteria.facing==='West' && facing.includes('west')) || (criteria.facing==='North' && (facing.includes('north') || facing.includes('south'))) || (criteria.facing==='Corner' && (facing.includes('cross') || facing.includes('corner') || facing.includes('-')));
    return statusMatch && sizeMatch && facingMatch;
}
function applySmartFinderHighlights() {
    const numbers=smartFinderCriteria ? (avatarDataPool[currentProject] || []).filter(plot=>Number(plot.plot_no)>0 && matchesSmartFinder(plot,smartFinderCriteria,currentProject)).map(plot=>String(plot.plot_no)) : null;
    window.smartFinderPlotNumbers=numbers;
    const matches=numbers===null ? null : new Set(numbers);
    document.querySelectorAll('.plot-dot, svg [data-plot]').forEach(element=>{
        const no=element.dataset.plotNo || element.dataset.plot;
        element.classList.toggle('matched-finder-dot',matches!==null && matches.has(no));
        element.classList.toggle('dimmed-finder-dot',matches!==null && !matches.has(no));
    });
    document.getElementById('matchedPlotCount')?.replaceChildren(String(numbers?.length || 0));
    const banner=document.getElementById('finderResultBanner');
    if(banner) banner.style.display=matches===null?'none':'flex';
    window.setAvatar3FinderMatches?.(numbers);
    if(document.getElementById('facingCompass')) applyFilters();
}

function setupSmartPlotFinder() {
    const backdrop = document.getElementById('smartFinderModalBackdrop');
    const closeBtn = document.getElementById('smartFinderCloseBtn');
    const headerBtn = document.getElementById('openPlotFinderHeaderBtn');
    const sidebarBtn = document.getElementById('openPlotFinderSidebarBtn');
    const runBtn = document.getElementById('runSmartFinderBtn');
    const resultBanner = document.getElementById('finderResultBanner');
    const matchedCountEl = document.getElementById('matchedPlotCount');
    const clearBannerBtn = document.getElementById('clearFinderMatchBtn');

    function openModal() {
        sidebar.classList.remove('show');
        document.querySelector('.sidebar-backdrop')?.classList.remove('active');
        if (backdrop) backdrop.classList.add('show');
    }

    function closeModal() {
        if (backdrop) backdrop.classList.remove('show');
    }

    if (headerBtn) headerBtn.addEventListener('click', openModal);
    if (sidebarBtn) sidebarBtn.addEventListener('click', openModal);
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (backdrop) {
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) closeModal();
        });
    }

    // Toggle chip selections in quiz modal
    ['finderSizeOptions', 'finderFacingOptions', 'finderStatusOptions'].forEach(containerId => {
        const container = document.getElementById(containerId);
        if (container) {
            const chips = container.querySelectorAll('.finder-chip');
            chips.forEach(chip => {
                chip.addEventListener('click', () => {
                    chips.forEach(c => c.classList.remove('active'));
                    chip.classList.add('active');
                });
            });
        }
    });

    function runFinderQuiz() {
        smartFinderCriteria = {
            size:document.querySelector('#finderSizeOptions .finder-chip.active')?.dataset.value || 'all',
            facing:document.querySelector('#finderFacingOptions .finder-chip.active')?.dataset.value || 'all',
            status:document.querySelector('#finderStatusOptions .finder-chip.active')?.dataset.value || 'AVAILABLE'
        };
        applySmartFinderHighlights(); closeModal();
    }
    function clearFinderMatches() {
        smartFinderCriteria=null; applySmartFinderHighlights();
    }

    if (runBtn) runBtn.addEventListener('click', runFinderQuiz);
    if (clearBannerBtn) clearBannerBtn.addEventListener('click', clearFinderMatches);
}

// ----------------------------------------------------
// Realtime Database Cloud Synchronization Engine
// ----------------------------------------------------
const FIREBASE_DB_URL = 'https://aspirealty-avatar-default-rtdb.asia-southeast1.firebasedatabase.app';

function syncRealtimePlotUpdate(project, plotNo, plotObject) {
    if (!FIREBASE_DB_URL) return;
    const endpoint = `${FIREBASE_DB_URL}/plots/${project}/${plotNo}.json`;
    fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plotObject)
    })
    .then(res => res.json())
    .then(data => {
        console.log(`[Realtime Cloud Sync] Plot #${plotNo} synced to cloud for ${project}`);
    })
    .catch(err => console.warn('[Cloud Sync Warning] Saved locally (offline):', err));
}

function startRealtimeCloudSync() {
    if (!FIREBASE_DB_URL) return;
    
    function fetchAndMergeCloudData() {
        fetch(`${FIREBASE_DB_URL}/plots.json`)
            .then(res => {
                if (!res.ok) throw new Error('Cloud fetch error');
                return res.json();
            })
            .then(cloudPlots => {
                if (!cloudPlots) return;
                let hasChanges = false;
                
                ['avatar1', 'avatar2', 'avatar3'].forEach(projKey => {
                    const projectCloudData = cloudPlots[projKey];
                    if (projectCloudData) {
                        const localPool = avatarDataPool[projKey] || [];
                        Object.keys(projectCloudData).forEach(plotNo => {
                            const cloudItem = projectCloudData[plotNo];
                            if (!cloudItem) return;
                            
                            let localItem = localPool.find(p => String(p.plot_no) === String(plotNo));
                            if (localItem) {
                                if (localItem.plot_status !== cloudItem.plot_status || 
                                    localItem.customer_name !== cloudItem.customer_name ||
                                    localItem.plot_size !== cloudItem.plot_size ||
                                    localItem.facing !== cloudItem.facing) {
                                    Object.assign(localItem, cloudItem);
                                    hasChanges = true;
                                }
                            } else {
                                localPool.push(cloudItem);
                                hasChanges = true;
                            }
                        });
                    }
                });

                if (hasChanges) {
                    plotData = avatarDataPool[currentProject] || [];
                    renderPlotDots();
                    updateStatistics();
                }
            })
            .catch(() => {});
    }

    fetchAndMergeCloudData();
    setInterval(fetchAndMergeCloudData, 4000);
}

// Global DOM Ready initializer for Interactive Features
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAppFeatures);
} else {
    initAppFeatures();
}

function initAppFeatures() {
    setupMapTipTimer();
    setupInterestModal();
    setupSiteVisitBooking();
    setupSidebarEmiCalculator();
    setupSmartPlotFinder();
    startRealtimeCloudSync();
}



// Refit the schematic after responsive layout changes, including drawer breakpoints.
const viewportResizeObserver = new ResizeObserver(() => {
    if (!isSatelliteActive && !is3DViewActive) fitMapToViewport();
});
viewportResizeObserver.observe(mapViewport);
if (window.innerWidth <= 600) document.getElementById('floatingLegendCard')?.classList.add('collapsed');

document.addEventListener('map-chrome-resized',()=>{requestAnimationFrame(()=>{if(is3DViewActive)window.reset3DCamera?.();else if(isSatelliteActive)fitSatelliteLayout();else fitMapToViewport();});});
