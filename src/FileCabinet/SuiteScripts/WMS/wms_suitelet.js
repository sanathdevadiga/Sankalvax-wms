/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 *
 * WMS - Warehouse Management System Suitelet
 * Professional Mobile-First Application
 * With Session Management, Caching & Offline Support
 */
define(['N/search', 'N/record', 'N/runtime', 'N/url', 'N/cache', 'N/format', 'N/https', 'N/encode'],
    function(search, record, runtime, url, cache, format, https, encode) {

        // OpenAI Configuration - Store API key in NetSuite Script Parameter or Custom Record
        var OPENAI_API_KEY = ''; // Set via script deployment parameter

        // Cache Configuration
        var CACHE_NAME = 'WMS_CACHE';
        var GLOBAL_CACHE_NAME = 'WMS_GLOBAL'; // Shared across all WMS modules
        var CACHE_TTL = 28800; // 8 hours
        var ITEMS_PER_PAGE = 20;

        function onRequest(context) {
            var request = context.request;
            var response = context.response;
            var params = request.parameters;
            var action = params.action || 'dashboard';

            try {
                switch(action) {
                    // Main Navigation
                    case 'dashboard':
                        renderDashboard(response);
                        break;

                    // Receiving Module
                    case 'receiving':
                        renderReceivingStart(response);
                        break;
                    case 'clear_receiving_location':
                        clearReceivingLocation(response);
                        break;
                    case 'receiving_location':
                        setReceivingLocation(response, params.location_id);
                        break;
                    case 'receiving_list':
                        renderReceivingList(response, params);
                        break;
                    case 'receive_po':
                        if (request.method === 'GET') {
                            renderReceivePO(response, params.po_id);
                        } else {
                            processReceiving(request, response);
                        }
                        break;
                    case 'search_po':
                        searchPO(response, params);
                        break;
                    case 'ir_details':
                        renderItemReceiptDetails(response, params.ir_id, params.qc_id);
                        break;
                    case 'save_draft':
                        saveDraft(request, response);
                        break;

                    // Quality Module
                    case 'quality':
                        renderQualityList(response, params);
                        break;
                    case 'qc_start':
                        startQualityCheck(response, params.qc_id);
                        break;
                    case 'qc_start_detailed':
                        startDetailedQC(request, response);
                        break;
                    case 'qc_line':
                        if (request.method === 'GET') {
                            renderQCLine(response, params.qc_id, parseInt(params.line) || 1, params.edit_mode === '1');
                        } else {
                            saveQCLineAndNavigate(request, response);
                        }
                        break;
                    case 'qc_summary':
                        renderQCSummary(response, params.qc_id, params.edit_mode === '1');
                        break;
                    case 'qc_complete':
                        completeQualityCheck(request, response);
                        break;
                    case 'qc_update_counts':
                        updateQCCounts(request, response);
                        break;
                    case 'qc_quick_pass':
                        quickPassAllLines(request, response);
                        break;
                    case 'qc_view':
                        renderQCView(response, params.qc_id);
                        break;
                    case 'reopen_qc':
                        reopenQCForEdit(response, params.qc_id);
                        break;

                    // Bin Put-Away Module
                    case 'putaway':
                        renderBinPutaway(response, params.qc_id);
                        break;
                    case 'putaway_line':
                        if (request.method === 'GET') {
                            renderPutawayLine(response, params.qc_id, parseInt(params.line) || 1);
                        } else {
                            processPutawayLine(request, response);
                        }
                        break;
                    case 'putaway_bulk':
                        processBulkPutaway(request, response);
                        break;
                    case 'putaway_process':
                        processPutawayScanner(request, response);
                        break;
                    case 'putaway_complete':
                        completePutaway(response, params.qc_id);
                        break;
                    case 'save_putaway_draft':
                        savePutawayDraftAction(request, response);
                        break;

                    // AI Packing Slip Module
                    case 'ai_upload':
                        renderAIUpload(response);
                        break;
                    case 'ai_process':
                        processAIPackingSlip(request, response);
                        break;
                    case 'ai_review':
                        renderAIReview(response, params);
                        break;
                    case 'ai_assign_bins':
                        if (request.method === 'GET') {
                            renderAIBinAssignment(response, params);
                        } else {
                            processAIBinAssignment(request, response);
                        }
                        break;
                    case 'ai_create_ir':
                        createAIItemReceipt(request, response);
                        break;
                    case 'ai_save_edits':
                        saveAIEdits(request, response);
                        break;

                    // Shipping Module
                    case 'shipping':
                        renderShippingStart(response);
                        break;
                    case 'shipping_location':
                        setShippingLocation(response, params.location_id);
                        break;
                    case 'shipping_dashboard':
                        renderShippingDashboard(response);
                        break;
                    case 'picking':
                        redirectToPicking(response);
                        break;
                    case 'packing':
                        renderPackingPage(response, params);
                        break;
                    case 'ship':
                        renderShipPage(response, params);
                        break;

                    // Redirect to Return Management Suitelet
                    case 'returns':
                        response.write('<script>window.location.href="' + getReturnSuiteletUrl() + '";</script>');
                        break;

                    default:
                        renderDashboard(response);
                }
            } catch (e) {
                log.error('WMS Suitelet Error', e);
                response.write(getHeader('Error', null, false) +
                    '<div class="error-page"><div class="error-icon">⚠️</div>' +
                    '<h2>Something went wrong</h2><p>' + e.message + '</p>' +
                    '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-primary">Back to Home</a></div>' +
                    getFooter());
            }
        }

        // ==================== CACHE MANAGEMENT ====================
        function getCache() {
            return cache.getCache({name: CACHE_NAME, scope: cache.Scope.PROTECTED});
        }

        function getCacheKey(type, userId, extra) {
            return type + '_' + userId + (extra ? '_' + extra : '');
        }

        function setSession(key, value) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            wmsCache.put({
                key: getCacheKey('session', userId, key),
                value: JSON.stringify(value),
                ttl: CACHE_TTL
            });
        }

        function getSession(key) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            var data = wmsCache.get({key: getCacheKey('session', userId, key)});
            return data ? JSON.parse(data) : null;
        }

        function clearSession(key) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            wmsCache.remove({key: getCacheKey('session', userId, key)});
        }

        // Global WMS Location - shared across all WMS modules
        function getGlobalLocation() {
            try {
                var globalCache = cache.getCache({name: GLOBAL_CACHE_NAME, scope: cache.Scope.PUBLIC});
                var userId = runtime.getCurrentUser().id;
                var data = globalCache.get({key: 'wms_location_' + userId});
                return data ? JSON.parse(data) : null;
            } catch(e) {
                log.debug('getGlobalLocation error', e.message);
                return null;
            }
        }

        function setGlobalLocation(locationId, locationName) {
            try {
                var globalCache = cache.getCache({name: GLOBAL_CACHE_NAME, scope: cache.Scope.PUBLIC});
                var userId = runtime.getCurrentUser().id;
                globalCache.put({
                    key: 'wms_location_' + userId,
                    value: JSON.stringify({id: locationId, name: locationName, timestamp: new Date().getTime()}),
                    ttl: CACHE_TTL
                });
                log.debug('Global Location Set', 'ID: ' + locationId + ', Name: ' + locationName);
            } catch(e) {
                log.debug('setGlobalLocation error', e.message);
            }
        }

        function clearGlobalLocation() {
            try {
                var globalCache = cache.getCache({name: GLOBAL_CACHE_NAME, scope: cache.Scope.PUBLIC});
                var userId = runtime.getCurrentUser().id;
                globalCache.remove({key: 'wms_location_' + userId});
            } catch(e) {
                log.debug('clearGlobalLocation error', e.message);
            }
        }

        function saveDraftData(poId, data) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            wmsCache.put({
                key: getCacheKey('draft', userId, 'po_' + poId),
                value: JSON.stringify(data),
                ttl: CACHE_TTL
            });
        }

        function getDraftData(poId) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            var data = wmsCache.get({key: getCacheKey('draft', userId, 'po_' + poId)});
            return data ? JSON.parse(data) : null;
        }

        function clearDraftData(poId) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            wmsCache.remove({key: getCacheKey('draft', userId, 'po_' + poId)});
        }

        // Putaway draft functions
        function savePutawayDraft(qcId, data) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            wmsCache.put({
                key: getCacheKey('putaway', userId, 'qc_' + qcId),
                value: JSON.stringify(data),
                ttl: CACHE_TTL
            });
        }

        function getPutawayDraft(qcId) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            var data = wmsCache.get({key: getCacheKey('putaway', userId, 'qc_' + qcId)});
            return data ? JSON.parse(data) : null;
        }

        function clearPutawayDraft(qcId) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            wmsCache.remove({key: getCacheKey('putaway', userId, 'qc_' + qcId)});
        }

        function saveQCLineCache(qcId, lineNum, data) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            wmsCache.put({
                key: getCacheKey('qc', userId, qcId + '_line_' + lineNum),
                value: JSON.stringify(data),
                ttl: CACHE_TTL
            });
        }

        function getQCLineCache(qcId, lineNum) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            var data = wmsCache.get({key: getCacheKey('qc', userId, qcId + '_line_' + lineNum)});
            return data ? JSON.parse(data) : null;
        }

        function clearQCCache(qcId, totalLines) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            for (var i = 1; i <= totalLines; i++) {
                wmsCache.remove({key: getCacheKey('qc', userId, qcId + '_line_' + i)});
            }
        }

        // ==================== DASHBOARD ====================
        function renderDashboard(response) {
            var currentUser = runtime.getCurrentUser();
            var html = getHeader('Home', null, false);

            // Welcome Section
            html += '<div class="welcome-section">';
            html += '<div class="welcome-content">';
            html += '<h1>Welcome to WMS</h1>';
            html += '<div class="user-info">';
            html += '<div class="user-avatar">' + getInitials(currentUser.name) + '</div>';
            html += '<div class="user-details">';
            html += '<div class="user-name">' + currentUser.name + '</div>';
            html += '<div class="user-role">' + currentUser.role + '</div>';
            html += '</div>';
            html += '</div>';
            html += '<div class="date-time">' + formatDateTime(new Date()) + '</div>';
            html += '</div>';
            html += '</div>';

            // Module Grid
            html += '<div class="modules-section">';
            html += '<h2>Select Module</h2>';
            html += '<div class="modules-grid">';

            // Receive Module (Active)
            html += '<a href="' + getSuiteletUrl('receiving') + '" class="module-card active">';
            html += '<div class="module-icon">📦</div>';
            html += '<div class="module-name">Receive</div>';
            html += '<div class="module-desc">Receive Purchase Orders</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Quality Module (Active)
            html += '<a href="' + getSuiteletUrl('quality') + '" class="module-card active">';
            html += '<div class="module-icon">✅</div>';
            html += '<div class="module-name">Quality</div>';
            html += '<div class="module-desc">Quality Analysis</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Inventory Module (Active)
            html += '<a href="' + getInventorySuiteletUrl() + '" class="module-card active">';
            html += '<div class="module-icon">📊</div>';
            html += '<div class="module-name">Inventory</div>';
            html += '<div class="module-desc">Inventory Reports</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Shipping Module (Active)
            html += '<a href="' + getShippingSuiteletUrl() + '" class="module-card active">';
            html += '<div class="module-icon">🚚</div>';
            html += '<div class="module-name">Shipping</div>';
            html += '<div class="module-desc">Pick, Pack & Ship</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Returns Module (Active)
            html += '<a href="' + getReturnSuiteletUrl() + '" class="module-card active">';
            html += '<div class="module-icon">↩️</div>';
            html += '<div class="module-name">Returns</div>';
            html += '<div class="module-desc">Return Management</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            html += '</div></div>';

            // Quick Stats
            html += '<div class="quick-stats">';
            html += '<h2>Today\'s Overview</h2>';
            var stats = getQuickStats();
            html += '<div class="stats-row">';
            html += '<div class="stat-item"><span class="stat-num">' + stats.pendingPO + '</span><span class="stat-label">Pending POs</span></div>';
            html += '<div class="stat-item"><span class="stat-num">' + stats.pendingQC + '</span><span class="stat-label">Pending QC</span></div>';
            html += '<div class="stat-item"><span class="stat-num">' + stats.todayReceipts + '</span><span class="stat-label">Receipts Today</span></div>';
            html += '</div></div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== AI PACKING SLIP MODULE ====================

        function renderAIUpload(response) {
            var locationSession = getSession('receiving_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('receiving') + '";</script>');
                return;
            }

            var html = getHeader('AI Packing Slip', locationSession, true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('receiving_list') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            // AI Upload Section
            html += '<div class="ai-upload-page">';
            html += '<div class="ai-header">';
            html += '<div class="ai-header-icon">🤖</div>';
            html += '<h2>AI Packing Slip Scanner</h2>';
            html += '<p>Capture or upload packing slip images and our AI will automatically extract PO number, items, quantities, and serial numbers.</p>';
            html += '</div>';

            // Tab Selection
            html += '<div class="upload-tabs">';
            html += '<button type="button" class="upload-tab active" data-tab="camera" onclick="switchTab(\'camera\')">';
            html += '<span class="tab-icon">📷</span> Camera';
            html += '</button>';
            html += '<button type="button" class="upload-tab" data-tab="file" onclick="switchTab(\'file\')">';
            html += '<span class="tab-icon">📄</span> Upload File';
            html += '</button>';
            html += '</div>';

            // Camera Capture Section
            html += '<div id="cameraSection" class="upload-section active">';
            html += '<div class="camera-container">';
            html += '<video id="cameraVideo" autoplay playsinline></video>';
            html += '<div class="camera-overlay">';
            html += '<div class="camera-frame"></div>';
            html += '</div>';
            html += '<div class="camera-controls">';
            html += '<button type="button" id="switchCameraBtn" class="camera-btn secondary" onclick="switchCamera()">';
            html += '<span>🔄</span>';
            html += '</button>';
            html += '<button type="button" id="captureBtn" class="camera-btn primary" onclick="captureImage()">';
            html += '<span>📸</span>';
            html += '</button>';
            html += '<button type="button" id="flashBtn" class="camera-btn secondary" onclick="toggleFlash()">';
            html += '<span>⚡</span>';
            html += '</button>';
            html += '</div>';
            html += '</div>';

            // Captured Images Preview
            html += '<div id="capturedImagesSection" class="captured-images-section" style="display:none">';
            html += '<div class="captured-header">';
            html += '<span class="captured-title">Captured Images</span>';
            html += '<button type="button" class="btn-link" onclick="clearAllImages()">Clear All</button>';
            html += '</div>';
            html += '<div id="capturedImagesList" class="captured-images-list"></div>';
            html += '<button type="button" id="addMoreBtn" class="btn btn-secondary btn-block" onclick="showCamera()">';
            html += '<span>+ Add More Images</span>';
            html += '</button>';
            html += '</div>';

            html += '</div>';

            // File Upload Section
            html += '<div id="fileSection" class="upload-section">';
            html += '<form id="aiUploadForm" class="ai-upload-form" enctype="multipart/form-data">';

            html += '<div class="upload-area" id="uploadArea">';
            html += '<div class="upload-icon">📄</div>';
            html += '<div class="upload-text">Tap to select file or drag & drop</div>';
            html += '<div class="upload-hint">Supports: JPG, PNG, PDF</div>';
            html += '<input type="file" id="fileInput" name="packingSlip" accept="image/*,.pdf" style="display:none">';
            html += '</div>';

            html += '<div id="filePreview" class="file-preview" style="display:none">';
            html += '<div class="preview-header">';
            html += '<span class="preview-icon">📎</span>';
            html += '<span class="preview-name" id="fileName"></span>';
            html += '<button type="button" class="preview-remove" id="removeFile">✕</button>';
            html += '</div>';
            html += '<div id="imagePreview" class="image-preview"></div>';
            html += '</div>';

            html += '</form>';
            html += '</div>';

            // Process Button (shared)
            html += '<button type="button" id="processBtn" class="btn btn-primary btn-lg btn-block" disabled onclick="processImages()">';
            html += '<span class="btn-icon">🔍</span> Analyze with AI';
            html += '</button>';

            // Processing Overlay
            html += '<div id="processingOverlay" class="processing-overlay" style="display:none">';
            html += '<div class="processing-content">';
            html += '<div class="processing-spinner"></div>';
            html += '<div class="processing-text">AI is analyzing your packing slip...</div>';
            html += '<div class="processing-hint">This may take a few seconds</div>';
            html += '</div>';
            html += '</div>';

            html += '</div>';

            // Load PDF.js library for PDF to image conversion
            html += '<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>';

            // JavaScript
            html += '<script>';

            // Variables
            html += 'var capturedImages = [];';
            html += 'var videoStream = null;';
            html += 'var currentCamera = "environment";';
            html += 'var flashEnabled = false;';
            html += 'var activeTab = "camera";';

            // Set PDF.js worker
            html += 'if (window.pdfjsLib) { pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; }';

            // Tab switching
            html += 'function switchTab(tab) {';
            html += '  activeTab = tab;';
            html += '  document.querySelectorAll(".upload-tab").forEach(function(t) { t.classList.remove("active"); });';
            html += '  document.querySelector(".upload-tab[data-tab=\'" + tab + "\']").classList.add("active");';
            html += '  document.querySelectorAll(".upload-section").forEach(function(s) { s.classList.remove("active"); });';
            html += '  document.getElementById(tab + "Section").classList.add("active");';
            html += '  if (tab === "camera") { startCamera(); } else { stopCamera(); }';
            html += '  updateProcessButton();';
            html += '}';

            // Camera functions
            html += 'async function startCamera() {';
            html += '  try {';
            html += '    if (videoStream) { videoStream.getTracks().forEach(function(t) { t.stop(); }); }';
            html += '    var constraints = { video: { facingMode: currentCamera, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false };';
            html += '    videoStream = await navigator.mediaDevices.getUserMedia(constraints);';
            html += '    document.getElementById("cameraVideo").srcObject = videoStream;';
            html += '  } catch(err) {';
            html += '    console.error("Camera error:", err);';
            html += '    alert("Could not access camera. Please check permissions or use file upload.");';
            html += '  }';
            html += '}';

            html += 'function stopCamera() {';
            html += '  if (videoStream) { videoStream.getTracks().forEach(function(t) { t.stop(); }); videoStream = null; }';
            html += '}';

            html += 'function switchCamera() {';
            html += '  currentCamera = currentCamera === "environment" ? "user" : "environment";';
            html += '  startCamera();';
            html += '}';

            html += 'function toggleFlash() {';
            html += '  flashEnabled = !flashEnabled;';
            html += '  document.getElementById("flashBtn").classList.toggle("active", flashEnabled);';
            html += '  if (videoStream) {';
            html += '    var track = videoStream.getVideoTracks()[0];';
            html += '    if (track.getCapabilities && track.getCapabilities().torch) {';
            html += '      track.applyConstraints({ advanced: [{ torch: flashEnabled }] });';
            html += '    }';
            html += '  }';
            html += '}';

            // Capture image - high quality PNG for better OCR
            html += 'function captureImage() {';
            html += '  var video = document.getElementById("cameraVideo");';
            html += '  var canvas = document.createElement("canvas");';
            html += '  canvas.width = video.videoWidth;';
            html += '  canvas.height = video.videoHeight;';
            html += '  var ctx = canvas.getContext("2d");';
            html += '  ctx.drawImage(video, 0, 0);';
            html += '  var imageData = canvas.toDataURL("image/png");';  // PNG for better quality OCR
            html += '  var base64 = imageData.split(",")[1];';
            html += '  capturedImages.push({ data: base64, preview: imageData, id: Date.now(), type: "image/png" });';
            html += '  updateCapturedImagesUI();';
            html += '  updateProcessButton();';
            html += '}';

            // Show camera after capturing
            html += 'function showCamera() {';
            html += '  document.querySelector(".camera-container").style.display = "block";';
            html += '  document.getElementById("addMoreBtn").style.display = "none";';
            html += '  startCamera();';
            html += '}';

            // Update captured images UI
            html += 'function updateCapturedImagesUI() {';
            html += '  var section = document.getElementById("capturedImagesSection");';
            html += '  var list = document.getElementById("capturedImagesList");';
            html += '  if (capturedImages.length > 0) {';
            html += '    section.style.display = "block";';
            html += '    list.innerHTML = "";';
            html += '    capturedImages.forEach(function(img, idx) {';
            html += '      var div = document.createElement("div");';
            html += '      div.className = "captured-image-item";';
            html += '      div.innerHTML = "<img src=\'" + img.preview + "\'><span class=\'image-num\'>" + (idx + 1) + "</span><button type=\'button\' class=\'remove-image\' onclick=\'removeImage(" + img.id + ")\'>✕</button>";';
            html += '      list.appendChild(div);';
            html += '    });';
            html += '    document.querySelector(".camera-container").style.display = "none";';
            html += '    document.getElementById("addMoreBtn").style.display = "block";';
            html += '  } else {';
            html += '    section.style.display = "none";';
            html += '    document.querySelector(".camera-container").style.display = "block";';
            html += '  }';
            html += '}';

            // Remove image
            html += 'function removeImage(id) {';
            html += '  capturedImages = capturedImages.filter(function(img) { return img.id !== id; });';
            html += '  updateCapturedImagesUI();';
            html += '  updateProcessButton();';
            html += '}';

            // Clear all images
            html += 'function clearAllImages() {';
            html += '  capturedImages = [];';
            html += '  updateCapturedImagesUI();';
            html += '  updateProcessButton();';
            html += '  startCamera();';
            html += '}';

            // Update process button
            html += 'function updateProcessButton() {';
            html += '  var btn = document.getElementById("processBtn");';
            html += '  if (activeTab === "camera") {';
            html += '    btn.disabled = capturedImages.length === 0;';
            html += '  } else {';
            html += '    btn.disabled = !document.getElementById("fileInput").files || !document.getElementById("fileInput").files[0];';
            html += '  }';
            html += '}';

            // File upload handling
            html += 'var uploadArea = document.getElementById("uploadArea");';
            html += 'var fileInput = document.getElementById("fileInput");';
            html += 'var filePreview = document.getElementById("filePreview");';
            html += 'var fileName = document.getElementById("fileName");';
            html += 'var imagePreview = document.getElementById("imagePreview");';
            html += 'var removeFileBtn = document.getElementById("removeFile");';

            html += 'uploadArea.onclick = function() { fileInput.click(); };';

            html += 'fileInput.onchange = function() {';
            html += '  if (this.files && this.files[0]) {';
            html += '    var file = this.files[0];';
            html += '    fileName.textContent = file.name;';
            html += '    uploadArea.style.display = "none";';
            html += '    filePreview.style.display = "block";';
            html += '    updateProcessButton();';
            html += '    if (file.type.startsWith("image/")) {';
            html += '      var reader = new FileReader();';
            html += '      reader.onload = function(e) {';
            html += '        imagePreview.innerHTML = "<img src=\'" + e.target.result + "\' style=\'max-width:100%;border-radius:8px;\'>";';
            html += '      };';
            html += '      reader.readAsDataURL(file);';
            html += '    } else {';
            html += '      imagePreview.innerHTML = "<div class=\'pdf-icon\'>📄 PDF Document</div>";';
            html += '    }';
            html += '  }';
            html += '};';

            html += 'removeFileBtn.onclick = function(e) {';
            html += '  e.stopPropagation();';
            html += '  fileInput.value = "";';
            html += '  uploadArea.style.display = "block";';
            html += '  filePreview.style.display = "none";';
            html += '  imagePreview.innerHTML = "";';
            html += '  updateProcessButton();';
            html += '};';

            // PDF to image conversion
            html += 'async function pdfToImage(pdfData) {';
            html += '  var pdf = await pdfjsLib.getDocument({data: atob(pdfData)}).promise;';
            html += '  var page = await pdf.getPage(1);';
            html += '  var scale = 2;';
            html += '  var viewport = page.getViewport({scale: scale});';
            html += '  var canvas = document.createElement("canvas");';
            html += '  var context = canvas.getContext("2d");';
            html += '  canvas.height = viewport.height;';
            html += '  canvas.width = viewport.width;';
            html += '  await page.render({canvasContext: context, viewport: viewport}).promise;';
            html += '  return canvas.toDataURL("image/png").split(",")[1];';
            html += '}';

            // Combine multiple images into one
            html += 'async function combineImages(images) {';
            html += '  if (images.length === 1) return images[0].data;';
            html += '  var loadedImages = await Promise.all(images.map(function(img) {';
            html += '    return new Promise(function(resolve) {';
            html += '      var i = new Image();';
            html += '      i.onload = function() { resolve(i); };';
            html += '      i.src = img.preview;';
            html += '    });';
            html += '  }));';
            html += '  var totalHeight = loadedImages.reduce(function(h, img) { return h + img.height; }, 0);';
            html += '  var maxWidth = Math.max.apply(null, loadedImages.map(function(img) { return img.width; }));';
            html += '  var canvas = document.createElement("canvas");';
            html += '  canvas.width = maxWidth;';
            html += '  canvas.height = totalHeight;';
            html += '  var ctx = canvas.getContext("2d");';
            html += '  var y = 0;';
            html += '  loadedImages.forEach(function(img) {';
            html += '    ctx.drawImage(img, 0, y);';
            html += '    y += img.height;';
            html += '  });';
            html += '  return canvas.toDataURL("image/png").split(",")[1];';  // PNG for better quality
            html += '}';

            // Send to server - supports single image or array of images
            html += 'function sendToServer(imageData, fileType, fileName) {';
            html += '  var processingText = document.querySelector(".processing-text");';
            html += '  processingText.textContent = "AI is analyzing your packing slip...";';
            html += '  var body = { action: "ai_process", fileName: fileName, fileType: fileType };';
            html += '  if (Array.isArray(imageData)) {';
            html += '    body.imageArray = JSON.stringify(imageData);';
            html += '  } else {';
            html += '    body.fileData = imageData;';
            html += '  }';
            html += '  fetch("' + getSuiteletUrl('ai_process') + '", {';
            html += '    method: "POST",';
            html += '    body: new URLSearchParams(body)';
            html += '  })';
            html += '  .then(function(r) { return r.json(); })';
            html += '  .then(function(data) {';
            html += '    if (data.success) {';
            html += '      window.location.href = "' + getSuiteletUrl('ai_review') + '&session_id=" + data.session_id;';
            html += '    } else {';
            html += '      document.getElementById("processingOverlay").style.display = "none";';
            html += '      document.getElementById("processBtn").disabled = false;';
            html += '      alert("Error: " + data.error);';
            html += '    }';
            html += '  })';
            html += '  .catch(function(err) {';
            html += '    document.getElementById("processingOverlay").style.display = "none";';
            html += '    document.getElementById("processBtn").disabled = false;';
            html += '    alert("Error processing: " + err.message);';
            html += '  });';
            html += '}';

            // Process images
            html += 'async function processImages() {';
            html += '  document.getElementById("processingOverlay").style.display = "flex";';
            html += '  document.getElementById("processBtn").disabled = true;';
            html += '  var processingText = document.querySelector(".processing-text");';
            html += '  try {';
            html += '    if (activeTab === "camera") {';
            html += '      if (capturedImages.length === 0) return;';
            html += '      processingText.textContent = "Preparing images...";';
            html += '      var imageArray = capturedImages.map(function(img) { return { data: img.data, type: img.type || "image/png" }; });';
            html += '      sendToServer(imageArray, "image/png", "camera_capture.png");';
            html += '    } else {';
            html += '      var file = fileInput.files[0];';
            html += '      if (!file) return;';
            html += '      if (file.type === "application/pdf") {';
            html += '        processingText.textContent = "Converting PDF to image...";';
            html += '        var reader = new FileReader();';
            html += '        reader.onload = async function(e) {';
            html += '          try {';
            html += '            var base64Pdf = e.target.result.split(",")[1];';
            html += '            var imageBase64 = await pdfToImage(base64Pdf);';
            html += '            sendToServer(imageBase64, "image/png", file.name);';
            html += '          } catch(pdfErr) {';
            html += '            document.getElementById("processingOverlay").style.display = "none";';
            html += '            document.getElementById("processBtn").disabled = false;';
            html += '            alert("Error converting PDF: " + pdfErr.message);';
            html += '          }';
            html += '        };';
            html += '        reader.readAsDataURL(file);';
            html += '      } else {';
            html += '        var reader = new FileReader();';
            html += '        reader.onload = function(e) {';
            html += '          var base64 = e.target.result.split(",")[1];';
            html += '          sendToServer(base64, file.type, file.name);';
            html += '        };';
            html += '        reader.readAsDataURL(file);';
            html += '      }';
            html += '    }';
            html += '  } catch(err) {';
            html += '    document.getElementById("processingOverlay").style.display = "none";';
            html += '    document.getElementById("processBtn").disabled = false;';
            html += '    alert("Error: " + err.message);';
            html += '  }';
            html += '}';

            // Initialize camera on load
            html += 'document.addEventListener("DOMContentLoaded", function() { startCamera(); });';

            html += '</script>';

            // Camera styles - responsive for iPad
            html += '<style>';
            html += '.ai-upload-page { padding-bottom: 100px; }';  // Space for fixed button
            html += '.ai-upload-page { overflow-x: hidden; }';
            html += '.upload-tabs { display: flex; gap: 8px; margin-bottom: 16px; }';
            html += '.upload-tab { flex: 1; padding: 12px; border: 2px solid #e5e7eb; background: white; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; }';
            html += '.upload-tab.active { border-color: #1a365d; background: #1a365d; color: white; }';
            html += '.tab-icon { font-size: 18px; }';
            html += '.upload-section { display: none; overflow: hidden; }';
            html += '.upload-section.active { display: block; }';
            html += '.camera-container { position: relative; background: #000; border-radius: 12px; overflow: hidden; width: 100%; box-sizing: border-box; }';
            html += '#cameraVideo { width: 100%; display: block; height: 40vh; min-height: 200px; max-height: 400px; object-fit: cover; }';
            html += '.camera-overlay { position: absolute; top: 0; left: 0; right: 0; bottom: 70px; display: flex; align-items: center; justify-content: center; pointer-events: none; }';
            html += '.camera-frame { width: 90%; height: 80%; border: 2px dashed rgba(255,255,255,0.5); border-radius: 8px; }';
            html += '.camera-controls { display: flex; justify-content: center; align-items: center; gap: 16px; padding: 12px; background: rgba(0,0,0,0.8); }';
            html += '.camera-btn { width: 44px; height: 44px; border-radius: 50%; border: none; cursor: pointer; font-size: 18px; display: flex; align-items: center; justify-content: center; }';
            html += '.camera-btn.primary { width: 60px; height: 60px; background: #ef4444; color: white; font-size: 24px; }';
            html += '.camera-btn.secondary { background: rgba(255,255,255,0.2); color: white; }';
            html += '.camera-btn.secondary.active { background: #fbbf24; color: #000; }';
            html += '.captured-images-section { margin-top: 12px; width: 100%; box-sizing: border-box; }';
            html += '.captured-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; }';
            html += '.captured-title { font-weight: 600; font-size: 14px; flex-shrink: 0; }';
            html += '.btn-link { background: none; border: none; color: #dc2626; font-size: 13px; cursor: pointer; padding: 4px 8px; flex-shrink: 0; }';
            html += '.captured-images-list { display: flex; gap: 8px; overflow-x: auto; padding: 8px 0; -webkit-overflow-scrolling: touch; max-width: 100%; }';
            html += '.captured-image-item { position: relative; flex-shrink: 0; width: 80px; height: 80px; border-radius: 8px; overflow: hidden; border: 2px solid #e5e7eb; }';
            html += '.captured-image-item img { width: 100%; height: 100%; object-fit: cover; }';
            html += '.captured-image-item .image-num { position: absolute; top: 4px; left: 4px; background: #1a365d; color: white; width: 22px; height: 22px; border-radius: 50%; font-size: 11px; display: flex; align-items: center; justify-content: center; font-weight: 600; }';
            html += '.captured-image-item .remove-image { position: absolute; top: 4px; right: 4px; background: #dc2626; color: white; width: 22px; height: 22px; border-radius: 50%; border: none; font-size: 12px; cursor: pointer; display: flex; align-items: center; justify-content: center; }';
            html += '#addMoreBtn { margin-top: 10px; }';
            // Fixed bottom button
            html += '#processBtn { position: fixed; bottom: 0; left: 0; right: 0; margin: 0; border-radius: 0; z-index: 100; padding: 16px; }';
            // iPad specific
            html += '@media (min-width: 768px) {';
            html += '  #cameraVideo { height: 35vh; max-height: 350px; }';
            html += '  .camera-btn { width: 50px; height: 50px; font-size: 20px; }';
            html += '  .camera-btn.primary { width: 65px; height: 65px; font-size: 26px; }';
            html += '  .captured-image-item { width: 100px; height: 100px; }';
            html += '  #processBtn { position: fixed; bottom: 16px; left: 16px; right: 16px; border-radius: 12px; }';
            html += '  .ai-upload-page { padding-bottom: 120px; }';
            html += '}';
            html += '</style>';

            html += getAIStyles();
            html += getFooter();
            response.write(html);
        }

        function processAIPackingSlip(request, response) {
            response.setHeader('Content-Type', 'application/json');

            try {
                var params = request.parameters;
                var fileData = params.fileData;
                var imageArray = params.imageArray;
                var fileName = params.fileName;
                var fileType = params.fileType;

                // Handle multiple images or single image
                var images = [];
                if (imageArray) {
                    try {
                        var parsedArray = JSON.parse(imageArray);
                        images = parsedArray.map(function(img) {
                            return { data: img.data, type: img.type || 'image/png' };
                        });
                    } catch(e) {
                        log.error('Failed to parse image array', e.message);
                    }
                } else if (fileData) {
                    images = [{ data: fileData, type: fileType }];
                }

                if (images.length === 0) {
                    response.write(JSON.stringify({success: false, error: 'No image data received'}));
                    return;
                }

                var locationSession = getSession('receiving_location');
                if (!locationSession) {
                    response.write(JSON.stringify({success: false, error: 'Location not set'}));
                    return;
                }

                // Call OpenAI Vision API with multiple images
                var aiResult = callOpenAIVision(images);

                if (!aiResult || !aiResult.data) {
                    response.write(JSON.stringify({success: false, error: 'Failed to extract data from image'}));
                    return;
                }

                var extractedData = aiResult.data;
                var tokenUsage = aiResult.usage;

                // Validate extracted data against NetSuite
                var validatedData = validateExtractedData(extractedData, locationSession.id);

                // Save to session
                var sessionId = 'ai_' + Date.now();
                setSession('ai_data_' + sessionId, {
                    extracted: extractedData,
                    validated: validatedData,
                    locationId: locationSession.id,
                    locationName: locationSession.name,
                    fileName: fileName,
                    timestamp: new Date().toISOString(),
                    tokenUsage: tokenUsage
                });

                response.write(JSON.stringify({
                    success: true,
                    session_id: sessionId
                }));

            } catch (e) {
                log.error('AI Process Error', e);
                response.write(JSON.stringify({success: false, error: e.message}));
            }
        }

        function callOpenAIVision(images) {
            try {
                // Build content array with text prompt and all images
                var content = [
                    {
                        type: 'text',
                        text: 'This is a warehouse receiving task. Please extract information from this packing slip document' +
                              (images.length > 1 ? ' (provided as ' + images.length + ' images)' : '') + ':\n\n' +
                              '1. Purchase Order Number (labeled as "Purchase Order" or "PO#", NOT the packing slip number or invoice number)\n' +
                              '2. Vendor/Supplier name (from "Ship From" section)\n' +
                              '3. Items with their part numbers (MPN column), descriptions, quantities, and serial numbers if listed\n\n' +
                              'Important: Read each character carefully. The MPN/part number identifies the product type. Serial numbers are individual unit identifiers usually listed below items.\n\n' +
                              'Return as JSON: {"po_number":"...","vendor_name":"...","items":[{"item_sku":"...","item_name":"...","quantity":1,"serial_numbers":[]}]}\n\n' +
                              'Only include data visible on the document. Return JSON only, no markdown.'
                    }
                ];

                // Add each image to the content array
                for (var i = 0; i < images.length; i++) {
                    var img = images[i];
                    var mediaType = img.type || 'image/png';
                    if (mediaType === 'application/pdf') {
                        mediaType = 'image/png';
                    }
                    content.push({
                        type: 'image_url',
                        image_url: {
                            url: 'data:' + mediaType + ';base64,' + img.data,
                            detail: 'high'
                        }
                    });
                }

                var requestBody = {
                    model: 'gpt-4o',
                    messages: [
                        {
                            role: 'user',
                            content: content
                        }
                    ],
                    max_tokens: 4096,
                    temperature: 0
                };

                var apiResponse = https.post({
                    url: 'https://api.openai.com/v1/chat/completions',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + OPENAI_API_KEY
                    },
                    body: JSON.stringify(requestBody)
                });

                log.debug('OpenAI Response', apiResponse.body);

                var responseData = JSON.parse(apiResponse.body);

                if (responseData.error) {
                    log.error('OpenAI API Error', responseData.error);
                    return null;
                }

                var content = responseData.choices[0].message.content;

                // Clean up the response (remove markdown code blocks if present)
                content = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();

                var extractedData = JSON.parse(content);

                // Extract token usage for cost tracking
                var usage = responseData.usage || {};
                var tokenUsage = {
                    prompt_tokens: usage.prompt_tokens || 0,
                    completion_tokens: usage.completion_tokens || 0,
                    total_tokens: usage.total_tokens || 0,
                    // GPT-4o pricing: Input $2.50/1M, Output $10.00/1M
                    input_cost: (usage.prompt_tokens || 0) * 0.0000025,
                    output_cost: (usage.completion_tokens || 0) * 0.00001,
                    total_cost: ((usage.prompt_tokens || 0) * 0.0000025) + ((usage.completion_tokens || 0) * 0.00001)
                };

                log.debug('OpenAI Token Usage', JSON.stringify(tokenUsage));

                return {
                    data: extractedData,
                    usage: tokenUsage
                };

            } catch (e) {
                log.error('OpenAI Vision Error', e);
                return null;
            }
        }

        function validateExtractedData(extractedData, locationId) {
            var result = {
                po: null,
                poValid: false,
                poError: null,
                items: [],
                hasErrors: false
            };

            // Validate PO Number
            if (extractedData.po_number) {
                try {
                    // Search at line level for location (location may be set only on lines, not header)
                    var poSearch = search.create({
                        type: search.Type.PURCHASE_ORDER,
                        filters: [
                            ['tranid', 'is', extractedData.po_number],
                            'AND',
                            ['location', 'anyof', locationId],
                            'AND',
                            ['mainline', 'is', 'F']
                        ],
                        columns: [
                            search.createColumn({name: 'internalid', summary: search.Summary.GROUP}),
                            search.createColumn({name: 'tranid', summary: search.Summary.GROUP}),
                            search.createColumn({name: 'status', summary: search.Summary.GROUP})
                        ]
                    });

                    var poResults = poSearch.run().getRange({start: 0, end: 1});

                    if (poResults.length > 0) {
                        var poResult = poResults[0];
                        var poId = poResult.getValue({name: 'internalid', summary: search.Summary.GROUP});

                        // Get vendor from mainline
                        var vendorName = '';
                        search.create({
                            type: search.Type.PURCHASE_ORDER,
                            filters: [['internalid', 'anyof', poId], 'AND', ['mainline', 'is', 'T']],
                            columns: ['entity']
                        }).run().each(function(r) {
                            vendorName = r.getText('entity');
                            return false;
                        });

                        result.po = {
                            id: poId,
                            tranid: poResult.getValue({name: 'tranid', summary: search.Summary.GROUP}),
                            vendor: vendorName,
                            status: poResult.getText({name: 'status', summary: search.Summary.GROUP})
                        };
                        result.poValid = true;

                        // Get PO Lines (all lines for this PO - location already verified above)
                        var poLineSearch = search.create({
                            type: search.Type.PURCHASE_ORDER,
                            filters: [
                                ['internalid', 'anyof', poId],
                                'AND',
                                ['mainline', 'is', 'F'],
                                'AND',
                                ['taxline', 'is', 'F'],
                                'AND',
                                ['cogs', 'is', 'F']
                            ],
                            columns: ['item', 'quantity', 'quantityshiprecv', 'quantitybilled', 'line', 'location']
                        });

                        var poLines = {};
                        poLineSearch.run().each(function(line) {
                            var itemId = line.getValue('item');
                            var itemName = line.getText('item');
                            poLines[itemId] = {
                                itemId: itemId,
                                itemName: itemName,
                                ordered: parseFloat(line.getValue('quantity')) || 0,
                                received: parseFloat(line.getValue('quantityshiprecv')) || 0,
                                remaining: 0,
                                line: line.getValue('line')
                            };
                            poLines[itemId].remaining = poLines[itemId].ordered - poLines[itemId].received;
                            return true;
                        });

                        // Match extracted items with PO lines
                        var matchedItemIds = {}; // Track already matched items to prevent duplicates
                        if (extractedData.items && extractedData.items.length > 0) {
                            for (var i = 0; i < extractedData.items.length; i++) {
                                var extItem = extractedData.items[i];
                                var itemResult = {
                                    extracted: extItem,
                                    matched: false,
                                    poLine: null,
                                    errors: [],
                                    warnings: []
                                };

                                // Try to find matching item in PO (excluding already matched items)
                                var matchedItem = findMatchingItem(extItem, poLines, matchedItemIds);

                                if (matchedItem) {
                                    itemResult.matched = true;
                                    itemResult.poLine = matchedItem;
                                    matchedItemIds[matchedItem.itemId] = true; // Mark as matched

                                    // Check quantity
                                    var extractedQty = parseFloat(extItem.quantity) || 0;
                                    if (extractedQty > matchedItem.remaining) {
                                        itemResult.warnings.push('Quantity (' + extractedQty + ') exceeds remaining (' + matchedItem.remaining + ')');
                                    }

                                    // Check if item is serialized
                                    try {
                                        var itemRec = record.load({type: record.Type.INVENTORY_ITEM, id: matchedItem.itemId, isDynamic: false});
                                        var isSerial = itemRec.getValue('isserialitem');
                                        itemResult.isSerial = isSerial === true || isSerial === 'T';

                                        if (itemResult.isSerial && (!extItem.serial_numbers || extItem.serial_numbers.length === 0)) {
                                            itemResult.warnings.push('Serialized item but no serial numbers captured');
                                        }
                                        if (itemResult.isSerial && extItem.serial_numbers && extItem.serial_numbers.length !== extractedQty) {
                                            itemResult.warnings.push('Serial count (' + extItem.serial_numbers.length + ') does not match quantity (' + extractedQty + ')');
                                        }
                                    } catch(e) {
                                        // Item might be assembly or other type
                                    }
                                } else {
                                    itemResult.errors.push('Item not found in PO');
                                    result.hasErrors = true;
                                }

                                result.items.push(itemResult);
                            }
                        }

                    } else {
                        result.poError = 'PO ' + extractedData.po_number + ' not found for this location';
                        result.hasErrors = true;
                    }
                } catch (e) {
                    result.poError = 'Error validating PO: ' + e.message;
                    result.hasErrors = true;
                }
            } else {
                result.poError = 'No PO number detected in packing slip';
                result.hasErrors = true;
            }

            return result;
        }

        // Normalize string for OCR comparison - handle common OCR errors
        function normalizeForOCR(str) {
            if (!str) return '';
            return str.toUpperCase()
                .replace(/[?]/g, '')           // Remove ? placeholders
                .replace(/0/g, 'O')             // 0 and O
                .replace(/1/g, 'I')             // 1 and I
                .replace(/2/g, 'Z')             // 2 and Z
                .replace(/5/g, 'S')             // 5 and S
                .replace(/8/g, 'B')             // 8 and B
                .replace(/[^A-Z0-9]/g, '');     // Remove special chars
        }

        // Calculate character-level similarity (handles OCR errors)
        function ocrSimilarity(str1, str2) {
            var s1 = normalizeForOCR(str1);
            var s2 = normalizeForOCR(str2);

            if (s1 === s2) return 1.0;
            if (!s1 || !s2) return 0;

            // Check if one contains the other
            if (s1.indexOf(s2) !== -1 || s2.indexOf(s1) !== -1) {
                return 0.9;
            }

            // Calculate Levenshtein-like similarity
            var longer = s1.length > s2.length ? s1 : s2;
            var shorter = s1.length > s2.length ? s2 : s1;

            if (longer.length === 0) return 1.0;

            var matchCount = 0;
            for (var i = 0; i < shorter.length; i++) {
                if (longer.indexOf(shorter[i]) !== -1) {
                    matchCount++;
                }
            }

            return matchCount / longer.length;
        }

        function findMatchingItem(extItem, poLines, excludeItemIds) {
            var bestMatch = null;
            var bestScore = 0;
            var extSku = extItem.item_sku || '';
            var extName = extItem.item_name || '';
            excludeItemIds = excludeItemIds || {};

            log.debug('findMatchingItem', 'Looking for: SKU=' + extSku + ', Name=' + extName);

            // Strategy 1: Direct SKU matching with OCR normalization
            for (var itemId in poLines) {
                // Skip already matched items
                if (excludeItemIds[itemId]) continue;

                var poLine = poLines[itemId];
                var poItemName = poLine.itemName || '';

                // Try exact match first
                if (extSku && poItemName.toUpperCase().indexOf(extSku.toUpperCase().replace(/[?]/g, '')) !== -1) {
                    log.debug('findMatchingItem', 'Exact SKU match: ' + extSku + ' -> ' + poItemName);
                    return poLine;
                }

                // Try OCR-normalized SKU match
                var skuScore = ocrSimilarity(extSku, poItemName);
                if (skuScore > bestScore) {
                    bestScore = skuScore;
                    bestMatch = poLine;
                }

                // Also try matching SKU to first part of item name (before space or -)
                var poItemParts = poItemName.split(/[\s\-\/]+/);
                for (var p = 0; p < Math.min(poItemParts.length, 3); p++) {
                    var partScore = ocrSimilarity(extSku, poItemParts[p]);
                    if (partScore > bestScore) {
                        bestScore = partScore;
                        bestMatch = poLine;
                    }
                }
            }

            // If SKU match is good enough (>70%), use it
            if (bestMatch && bestScore >= 0.7) {
                log.debug('findMatchingItem', 'OCR SKU match (' + (bestScore * 100).toFixed(0) + '%): ' + extSku + ' -> ' + bestMatch.itemName);
                return bestMatch;
            }

            // Strategy 2: Search NetSuite with cleaned SKU
            if (extSku) {
                var cleanSku = extSku.replace(/[?]/g, '').replace(/[^A-Za-z0-9\/\-]/g, '');
                try {
                    // Try starts with search
                    var skuPrefix = cleanSku.substring(0, Math.min(cleanSku.length, 6));
                    var itemSearch = search.create({
                        type: search.Type.ITEM,
                        filters: [['itemid', 'startswith', skuPrefix]],
                        columns: ['internalid', 'itemid']
                    });
                    var itemResults = itemSearch.run().getRange({start: 0, end: 10});

                    for (var i = 0; i < itemResults.length; i++) {
                        var foundId = itemResults[i].id;
                        if (poLines[foundId] && !excludeItemIds[foundId]) {
                            log.debug('findMatchingItem', 'NetSuite prefix search: ' + extSku + ' -> ' + poLines[foundId].itemName);
                            return poLines[foundId];
                        }
                    }
                } catch(e) {
                    log.error('findMatchingItem search error', e.message);
                }
            }

            // Strategy 3: Match by item name keywords
            if (extName) {
                var keywords = extName.toLowerCase().split(/[\s\-\/,]+/).filter(function(w) {
                    return w.length > 3 && !['inch', 'with', 'for', 'the', 'and', 'pro', 'max'].includes(w);
                });

                for (var itemId in poLines) {
                    // Skip already matched items
                    if (excludeItemIds[itemId]) continue;

                    var poLine = poLines[itemId];
                    var poNameLower = poLine.itemName.toLowerCase();
                    var matchedKeywords = 0;

                    keywords.forEach(function(kw) {
                        if (poNameLower.indexOf(kw) !== -1) {
                            matchedKeywords++;
                        }
                    });

                    var keywordScore = keywords.length > 0 ? matchedKeywords / keywords.length : 0;
                    if (keywordScore > bestScore) {
                        bestScore = keywordScore;
                        bestMatch = poLine;
                    }
                }

                if (bestMatch && bestScore >= 0.5) {
                    log.debug('findMatchingItem', 'Keyword match (' + (bestScore * 100).toFixed(0) + '%): ' + extName + ' -> ' + bestMatch.itemName);
                    return bestMatch;
                }
            }

            // Strategy 4: If only 1 or 2 items on PO, use position-based matching
            var poLineIds = Object.keys(poLines).filter(function(id) { return !excludeItemIds[id]; });
            if (poLineIds.length <= 2 && bestMatch && !excludeItemIds[bestMatch.itemId]) {
                log.debug('findMatchingItem', 'Limited items on PO, using best match: ' + (bestMatch ? bestMatch.itemName : 'none'));
                return bestMatch;
            }

            log.debug('findMatchingItem', 'No match found for: ' + extSku + ' / ' + extName + ' (best score: ' + (bestScore * 100).toFixed(0) + '%)');
            return null;
        }

        function calculateSimilarity(str1, str2) {
            return ocrSimilarity(str1, str2);
        }

        function renderAIReview(response, params) {
            var sessionId = params.session_id;
            var aiData = getSession('ai_data_' + sessionId);

            if (!aiData) {
                response.write('<script>alert("Session expired. Please upload again."); window.location.href="' + getSuiteletUrl('ai_upload') + '";</script>');
                return;
            }

            var html = getHeader('Review Extracted Data', null, true);

            // Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + aiData.locationName + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('ai_upload') + '" class="change-location-btn">Upload New</a>';
            html += '</div>';

            // Token Usage & Cost Display
            if (aiData.tokenUsage) {
                var usage = aiData.tokenUsage;
                html += '<div class="token-usage-bar">';
                html += '<div class="usage-item"><span class="usage-label">Tokens:</span> <span class="usage-value">' + usage.total_tokens.toLocaleString() + '</span></div>';
                html += '<div class="usage-item"><span class="usage-label">Input:</span> <span class="usage-value">' + usage.prompt_tokens.toLocaleString() + '</span></div>';
                html += '<div class="usage-item"><span class="usage-label">Output:</span> <span class="usage-value">' + usage.completion_tokens.toLocaleString() + '</span></div>';
                html += '<div class="usage-item cost"><span class="usage-label">Cost:</span> <span class="usage-value">$' + usage.total_cost.toFixed(4) + '</span></div>';
                html += '</div>';
            }

            var validated = aiData.validated;
            var extracted = aiData.extracted;

            // PO Section
            html += '<div class="ai-section">';
            html += '<div class="ai-section-header">';
            html += '<span class="section-icon">📋</span>';
            html += '<span class="section-title">Purchase Order</span>';
            if (validated.poValid) {
                html += '<span class="status-badge success">✓ Found</span>';
            } else {
                html += '<span class="status-badge error">✕ Error</span>';
            }
            html += '</div>';

            if (validated.poValid) {
                html += '<div class="po-info-card">';
                html += '<div class="po-info-row"><span class="label">PO Number:</span><span class="value">' + validated.po.tranid + '</span></div>';
                html += '<div class="po-info-row"><span class="label">Vendor:</span><span class="value">' + validated.po.vendor + '</span></div>';
                html += '<div class="po-info-row"><span class="label">Status:</span><span class="value">' + validated.po.status + '</span></div>';
                html += '</div>';
            } else {
                html += '<div class="error-card">';
                html += '<div class="error-icon">⚠️</div>';
                html += '<div class="error-text">' + validated.poError + '</div>';
                html += '<div class="extracted-value">Extracted: ' + (extracted.po_number || 'Not detected') + '</div>';
                html += '</div>';
            }
            html += '</div>';

            // Items Section
            html += '<div class="ai-section">';
            html += '<div class="ai-section-header">';
            html += '<span class="section-icon">📦</span>';
            html += '<span class="section-title">Items (' + validated.items.length + ')</span>';
            html += '</div>';

            if (validated.items.length === 0) {
                html += '<div class="empty-state small">';
                html += '<div class="empty-text">No items detected in packing slip</div>';
                html += '</div>';
            } else {
                html += '<div class="ai-items-list">';
                validated.items.forEach(function(item, idx) {
                    var hasError = item.errors.length > 0;
                    var hasWarning = item.warnings.length > 0;

                    html += '<div class="ai-item-card ' + (hasError ? 'has-error' : (hasWarning ? 'has-warning' : 'valid')) + '">';
                    html += '<div class="ai-item-header">';
                    html += '<span class="item-num">#' + (idx + 1) + '</span>';
                    if (item.matched) {
                        html += '<span class="match-badge success">✓ Matched</span>';
                    } else {
                        html += '<span class="match-badge error">✕ Not Found</span>';
                    }
                    html += '</div>';

                    html += '<div class="ai-item-body">';
                    html += '<div class="item-row"><span class="label">Extracted Name:</span><span class="value">' + (item.extracted.item_name || '-') + '</span></div>';
                    if (item.extracted.item_sku) {
                        html += '<div class="item-row"><span class="label">SKU:</span><span class="value">' + item.extracted.item_sku + '</span></div>';
                    }

                    if (item.matched && item.poLine) {
                        html += '<div class="matched-info">';
                        html += '<div class="item-row"><span class="label">Matched To:</span><span class="value">' + item.poLine.itemName + '</span></div>';
                        html += '<div class="item-row"><span class="label">PO Remaining:</span><span class="value">' + item.poLine.remaining + '</span></div>';
                        html += '</div>';

                        // Editable Quantity
                        html += '<div class="edit-section">';
                        html += '<div class="edit-row">';
                        html += '<span class="edit-label">Quantity:</span>';
                        html += '<div class="qty-edit-wrapper">';
                        html += '<button type="button" class="qty-btn minus" onclick="adjustQty(' + idx + ', -1)">−</button>';
                        html += '<input type="number" id="qty_' + idx + '" class="qty-input" value="' + (item.extracted.quantity || 0) + '" min="1" max="' + item.poLine.remaining + '" data-max="' + item.poLine.remaining + '" data-idx="' + idx + '" onchange="validateQty(' + idx + ')">';
                        html += '<button type="button" class="qty-btn plus" onclick="adjustQty(' + idx + ', 1)">+</button>';
                        html += '</div>';
                        html += '<span class="qty-hint">Max: ' + item.poLine.remaining + '</span>';
                        html += '</div>';
                        html += '<div id="qtyError_' + idx + '" class="field-error"></div>';
                        html += '</div>';

                        // Editable Serial Numbers - only for serialized items
                        if (item.isSerial) {
                            html += '<div class="serial-edit-section" id="serialSection_' + idx + '">';
                            html += '<div class="serial-edit-header">';
                            html += '<span class="serial-edit-title">Serial Numbers</span>';
                            html += '<span class="serial-count" id="serialCount_' + idx + '">(' + (item.extracted.serial_numbers ? item.extracted.serial_numbers.length : 0) + '/' + (item.extracted.quantity || 0) + ')</span>';
                            html += '</div>';
                            html += '<div class="serial-edit-list" id="serialList_' + idx + '">';
                            if (item.extracted.serial_numbers && item.extracted.serial_numbers.length > 0) {
                                item.extracted.serial_numbers.forEach(function(sn, snIdx) {
                                    html += '<div class="serial-edit-item" id="serial_' + idx + '_' + snIdx + '">';
                                    html += '<input type="text" class="serial-input" value="' + sn + '" data-idx="' + idx + '" onchange="updateSerialData(' + idx + ')">';
                                    html += '<button type="button" class="serial-remove-btn" onclick="removeSerial(' + idx + ', ' + snIdx + ')">✕</button>';
                                    html += '</div>';
                                });
                            }
                            html += '</div>';
                            html += '<button type="button" class="btn-add-serial" onclick="addSerial(' + idx + ')">+ Add Serial Number</button>';
                            html += '<div id="serialError_' + idx + '" class="field-error"></div>';
                            html += '</div>';
                        }
                    } else {
                        // Non-matched item - show read-only
                        html += '<div class="item-row"><span class="label">Quantity:</span><span class="value qty">' + (item.extracted.quantity || 0) + '</span></div>';
                        if (item.extracted.serial_numbers && item.extracted.serial_numbers.length > 0) {
                            html += '<div class="serial-section">';
                            html += '<div class="serial-header">Serial Numbers (' + item.extracted.serial_numbers.length + ')</div>';
                            html += '<div class="serial-tags">';
                            item.extracted.serial_numbers.forEach(function(sn) {
                                html += '<span class="serial-tag">' + sn + '</span>';
                            });
                            html += '</div>';
                            html += '</div>';
                        }
                    }

                    // Show warning for serialized items without serials
                    if (item.isSerial && (!item.extracted.serial_numbers || item.extracted.serial_numbers.length === 0)) {
                        html += '<div class="warning-text">⚠️ Serialized item - add serial numbers above</div>';
                    }

                    // Errors and Warnings
                    if (item.errors.length > 0) {
                        html += '<div class="item-errors">';
                        item.errors.forEach(function(err) {
                            html += '<div class="error-line">❌ ' + err + '</div>';
                        });
                        html += '</div>';
                    }
                    if (item.warnings.length > 0) {
                        html += '<div class="item-warnings">';
                        item.warnings.forEach(function(warn) {
                            html += '<div class="warning-line">⚠️ ' + warn + '</div>';
                        });
                        html += '</div>';
                    }

                    html += '</div>';
                    html += '</div>';
                });
                html += '</div>';
            }
            html += '</div>';

            // Action Buttons
            html += '<div class="ai-actions">';
            if (validated.poValid && validated.items.some(function(i) { return i.matched; })) {
                html += '<button type="button" id="continueBtn" class="btn btn-primary btn-lg btn-block" onclick="saveAndContinue()">';
                html += '<span class="btn-icon">📍</span> Continue to Bin Assignment';
                html += '</button>';
            }
            html += '<a href="' + getSuiteletUrl('ai_upload') + '" class="btn btn-secondary btn-lg btn-block">';
            html += '<span class="btn-icon">🔄</span> Upload Different Packing Slip';
            html += '</a>';
            html += '<a href="' + getSuiteletUrl('receiving_list') + '" class="btn btn-outline btn-lg btn-block">';
            html += 'Manual Receiving';
            html += '</a>';
            html += '</div>';

            // JavaScript for editing functionality
            html += '<script>';
            html += 'var sessionId = "' + sessionId + '";';
            html += 'var itemsData = ' + JSON.stringify(validated.items.map(function(item, idx) {
                return {
                    idx: idx,
                    matched: item.matched,
                    quantity: item.extracted.quantity || 0,
                    serial_numbers: item.extracted.serial_numbers || [],
                    maxQty: item.poLine ? item.poLine.remaining : 0,
                    isSerial: item.isSerial || false
                };
            })) + ';';

            html += 'function adjustQty(idx, delta) {';
            html += '  var input = document.getElementById("qty_" + idx);';
            html += '  var max = parseInt(input.dataset.max) || 999;';
            html += '  var newVal = parseInt(input.value) + delta;';
            html += '  if (newVal >= 1 && newVal <= max) {';
            html += '    input.value = newVal;';
            html += '    itemsData[idx].quantity = newVal;';
            html += '    updateSerialCount(idx);';
            html += '    validateItem(idx);';
            html += '  }';
            html += '}';

            html += 'function validateQty(idx) {';
            html += '  var input = document.getElementById("qty_" + idx);';
            html += '  var max = parseInt(input.dataset.max) || 999;';
            html += '  var val = parseInt(input.value) || 0;';
            html += '  if (val < 1) { input.value = 1; val = 1; }';
            html += '  if (val > max) { input.value = max; val = max; }';
            html += '  itemsData[idx].quantity = val;';
            html += '  updateSerialCount(idx);';
            html += '  validateItem(idx);';
            html += '}';

            html += 'function updateSerialCount(idx) {';
            html += '  var qty = itemsData[idx].quantity;';
            html += '  var serials = itemsData[idx].serial_numbers.length;';
            html += '  var countEl = document.getElementById("serialCount_" + idx);';
            html += '  if (countEl) countEl.textContent = "(" + serials + "/" + qty + ")";';
            html += '}';

            html += 'function addSerial(idx) {';
            html += '  var list = document.getElementById("serialList_" + idx);';
            html += '  var snIdx = itemsData[idx].serial_numbers.length;';
            html += '  var div = document.createElement("div");';
            html += '  div.className = "serial-edit-item";';
            html += '  div.id = "serial_" + idx + "_" + snIdx;';
            html += '  div.innerHTML = \'<input type="text" class="serial-input" value="" data-idx="\' + idx + \'" onchange="updateSerialData(\' + idx + \')"><button type="button" class="serial-remove-btn" onclick="removeSerial(\' + idx + \', \' + snIdx + \')">✕</button>\';';
            html += '  list.appendChild(div);';
            html += '  itemsData[idx].serial_numbers.push("");';
            html += '  updateSerialCount(idx);';
            html += '  div.querySelector("input").focus();';
            html += '}';

            html += 'function removeSerial(idx, snIdx) {';
            html += '  var el = document.getElementById("serial_" + idx + "_" + snIdx);';
            html += '  if (el) el.remove();';
            html += '  updateSerialData(idx);';
            html += '}';

            html += 'function updateSerialData(idx) {';
            html += '  var list = document.getElementById("serialList_" + idx);';
            html += '  var inputs = list.querySelectorAll(".serial-input");';
            html += '  itemsData[idx].serial_numbers = [];';
            html += '  inputs.forEach(function(inp) {';
            html += '    if (inp.value.trim()) itemsData[idx].serial_numbers.push(inp.value.trim());';
            html += '  });';
            html += '  updateSerialCount(idx);';
            html += '  validateItem(idx);';
            html += '}';

            html += 'function validateItem(idx) {';
            html += '  var item = itemsData[idx];';
            html += '  var qtyError = document.getElementById("qtyError_" + idx);';
            html += '  var serialError = document.getElementById("serialError_" + idx);';
            html += '  var valid = true;';
            html += '  if (qtyError) qtyError.textContent = "";';
            html += '  if (serialError) serialError.textContent = "";';
            html += '  if (item.quantity > item.maxQty) {';
            html += '    if (qtyError) qtyError.textContent = "Quantity exceeds PO remaining (" + item.maxQty + ")";';
            html += '    valid = false;';
            html += '  }';
            html += '  if (item.isSerial && item.serial_numbers.length !== item.quantity) {';
            html += '    if (serialError) serialError.textContent = "Serial count (" + item.serial_numbers.length + ") must match quantity (" + item.quantity + ")";';
            html += '    valid = false;';
            html += '  }';
            html += '  return valid;';
            html += '}';

            html += 'function validateAll() {';
            html += '  var allValid = true;';
            html += '  itemsData.forEach(function(item, idx) {';
            html += '    if (item.matched && !validateItem(idx)) allValid = false;';
            html += '  });';
            html += '  return allValid;';
            html += '}';

            html += 'function saveAndContinue() {';
            html += '  if (!validateAll()) {';
            html += '    alert("Please fix validation errors before continuing.");';
            html += '    return;';
            html += '  }';
            html += '  var btn = document.getElementById("continueBtn");';
            html += '  btn.disabled = true;';
            html += '  btn.innerHTML = "Saving...";';
            html += '  fetch("' + getSuiteletUrl('ai_save_edits') + '", {';
            html += '    method: "POST",';
            html += '    headers: {"Content-Type": "application/x-www-form-urlencoded"},';
            html += '    body: "session_id=" + sessionId + "&items=" + encodeURIComponent(JSON.stringify(itemsData))';
            html += '  }).then(function(r) { return r.json(); })';
            html += '  .then(function(data) {';
            html += '    if (data.success) {';
            html += '      window.location.href = "' + getSuiteletUrl('ai_assign_bins') + '&session_id=" + sessionId;';
            html += '    } else {';
            html += '      alert("Error: " + data.error);';
            html += '      btn.disabled = false;';
            html += '      btn.innerHTML = \'<span class="btn-icon">📍</span> Continue to Bin Assignment\';';
            html += '    }';
            html += '  }).catch(function(e) {';
            html += '    alert("Error saving: " + e.message);';
            html += '    btn.disabled = false;';
            html += '    btn.innerHTML = \'<span class="btn-icon">📍</span> Continue to Bin Assignment\';';
            html += '  });';
            html += '}';
            html += '</script>';

            html += getAIStyles();
            html += getFooter();
            response.write(html);
        }

        function saveAIEdits(request, response) {
            response.setHeader('Content-Type', 'application/json');
            try {
                var params = request.parameters;
                var sessionId = params.session_id;
                var itemsJson = params.items;

                if (!sessionId || !itemsJson) {
                    response.write(JSON.stringify({success: false, error: 'Missing session_id or items'}));
                    return;
                }

                var aiData = getSession('ai_data_' + sessionId);
                if (!aiData) {
                    response.write(JSON.stringify({success: false, error: 'Session expired'}));
                    return;
                }

                var editedItems = JSON.parse(itemsJson);

                // Update the validated items with edited data
                editedItems.forEach(function(editedItem) {
                    var idx = editedItem.idx;
                    if (aiData.validated.items[idx] && aiData.validated.items[idx].matched) {
                        // Update quantity
                        aiData.validated.items[idx].extracted.quantity = editedItem.quantity;
                        aiData.extracted.items[idx].quantity = editedItem.quantity;

                        // Update serial numbers
                        aiData.validated.items[idx].extracted.serial_numbers = editedItem.serial_numbers;
                        aiData.extracted.items[idx].serial_numbers = editedItem.serial_numbers;

                        // Clear previous warnings about serial count
                        aiData.validated.items[idx].warnings = aiData.validated.items[idx].warnings.filter(function(w) {
                            return w.indexOf('Serial count') === -1 && w.indexOf('serial numbers') === -1;
                        });
                    }
                });

                // Save updated session
                setSession('ai_data_' + sessionId, aiData);

                log.debug('AI Edits Saved', 'Session: ' + sessionId + ', Items updated: ' + editedItems.length);

                response.write(JSON.stringify({success: true}));

            } catch (e) {
                log.error('Save AI Edits Error', e);
                response.write(JSON.stringify({success: false, error: e.message}));
            }
        }

        function renderAIBinAssignment(response, params) {
            var sessionId = params.session_id;
            var aiData = getSession('ai_data_' + sessionId);

            if (!aiData) {
                response.write('<script>alert("Session expired."); window.location.href="' + getSuiteletUrl('ai_upload') + '";</script>');
                return;
            }

            // Get receiving bins (type 1) for the location
            var receiveBins = getBinsByType(aiData.locationId, '1');

            var html = getHeader('Assign Receiving Bins', null, true);

            // Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📋</span>';
            html += '<span class="location-text">PO: ' + aiData.validated.po.tranid + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('ai_review', {session_id: sessionId}) + '" class="change-location-btn">Back</a>';
            html += '</div>';

            // Bulk Bin Assignment with validation
            html += '<div class="bulk-bin-section">';
            html += '<div class="bulk-bin-header">';
            html += '<span class="bulk-icon">📦</span>';
            html += '<span class="bulk-title">Bulk Bin Assignment</span>';
            html += '</div>';
            html += '<div class="bulk-bin-body">';
            html += '<div class="bin-combo-wrapper">';
            html += '<input type="text" id="bulkBin" class="bin-scan-input" placeholder="Scan or select bin for all items..." autocomplete="off">';
            html += '<button type="button" class="bin-dropdown-btn" onclick="toggleBulkDropdown()">▼</button>';
            html += '<button type="button" class="bin-camera-btn" onclick="openBulkScanner()">📷</button>';
            html += '<div class="bin-dropdown-list" id="bulkBinDropdown"></div>';
            html += '</div>';
            html += '<div id="bulkBinDisplay" class="bin-display"></div>';
            html += '<div class="bulk-btn-row">';
            html += '<button type="button" id="applyBulkBtn" class="btn btn-secondary">Apply to All</button>';
            html += '<button type="button" id="clearAllBtn" class="btn btn-danger-outline">Clear All</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // Item Bin Assignment Form
            html += '<form id="binAssignForm" method="POST" action="' + getSuiteletUrl('ai_assign_bins') + '">';
            html += '<input type="hidden" name="action" value="ai_assign_bins">';
            html += '<input type="hidden" name="session_id" value="' + sessionId + '">';

            html += '<div class="bin-items-list">';

            var validItems = aiData.validated.items.filter(function(i) { return i.matched; });

            validItems.forEach(function(item, idx) {
                var qty = parseFloat(item.extracted.quantity) || 0;
                var serials = item.extracted.serial_numbers || [];

                html += '<div class="bin-item-card">';
                html += '<div class="bin-item-header">';
                html += '<div class="bin-item-name">' + item.poLine.itemName + '</div>';
                html += '<div class="bin-item-qty">Qty: ' + qty + '</div>';
                html += '</div>';

                if (item.isSerial && serials.length > 0) {
                    // Serial items - bin per serial
                    html += '<div class="serial-bins">';
                    serials.forEach(function(sn, snIdx) {
                        var inputId = 'bin_' + idx + '_' + snIdx;
                        html += '<div class="serial-bin-row">';
                        html += '<div class="serial-num">' + sn + '</div>';
                        html += '<div class="bin-input-wrapper">';
                        html += '<input type="text" id="' + inputId + '" name="' + inputId + '" class="bin-scan-input item-bin" placeholder="Scan bin..." autocomplete="off" data-idx="' + idx + '">';
                        html += '<button type="button" class="bin-camera-btn-sm" onclick="openItemScanner(\'' + inputId + '\')">📷</button>';
                        html += '<input type="hidden" id="' + inputId + '_id" name="' + inputId + '_id" value="">';
                        html += '</div>';
                        html += '<div id="' + inputId + '_display" class="bin-display-sm"></div>';
                        html += '<input type="hidden" name="serial_' + idx + '_' + snIdx + '" value="' + sn + '">';
                        html += '</div>';
                    });
                    html += '</div>';
                } else {
                    // Non-serial item - single bin
                    var inputId = 'bin_' + idx;
                    html += '<div class="single-bin-row">';
                    html += '<div class="bin-input-wrapper">';
                    html += '<input type="text" id="' + inputId + '" name="' + inputId + '" class="bin-scan-input item-bin" placeholder="Scan receiving bin..." autocomplete="off">';
                    html += '<button type="button" class="bin-camera-btn-sm" onclick="openItemScanner(\'' + inputId + '\')">📷</button>';
                    html += '<input type="hidden" id="' + inputId + '_id" name="' + inputId + '_id" value="">';
                    html += '</div>';
                    html += '<div id="' + inputId + '_display" class="bin-display-sm"></div>';
                    html += '</div>';
                }

                html += '<input type="hidden" name="item_' + idx + '" value="' + item.poLine.itemId + '">';
                html += '<input type="hidden" name="qty_' + idx + '" value="' + qty + '">';
                html += '<input type="hidden" name="line_' + idx + '" value="' + item.poLine.line + '">';
                html += '<input type="hidden" name="isSerial_' + idx + '" value="' + (item.isSerial ? '1' : '0') + '">';
                html += '</div>';
            });

            html += '</div>';

            html += '<input type="hidden" name="itemCount" value="' + validItems.length + '">';

            html += '<div class="ai-actions">';
            html += '<button type="submit" id="createIRBtn" class="btn btn-primary btn-lg btn-block">';
            html += '<span class="btn-icon">✓</span> Create Item Receipt';
            html += '</button>';
            html += '</div>';

            html += '</form>';

            // Camera Scanner Modal
            html += '<div id="scannerModal" class="scanner-modal">';
            html += '<div class="scanner-modal-content">';
            html += '<div class="scanner-header">';
            html += '<span class="scanner-title">Scan Bin Barcode</span>';
            html += '<button type="button" class="scanner-close" onclick="closeScanner()">×</button>';
            html += '</div>';
            html += '<div class="scanner-body">';
            html += '<video id="scannerVideo" autoplay playsinline></video>';
            html += '<div class="scanner-overlay"><div class="scanner-line"></div></div>';
            html += '</div>';
            html += '<div class="scanner-footer">';
            html += '<input type="text" id="manualBinInput" class="manual-bin-input" placeholder="Or enter bin manually...">';
            html += '<button type="button" class="btn btn-primary" onclick="applyManualBin()">Apply</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // JavaScript for bin validation and scanning
            html += '<script src="https://unpkg.com/@zxing/library@latest"></script>';
            html += '<script>';

            // Bins data
            html += 'var receiveBins = ' + JSON.stringify(receiveBins) + ';';
            html += 'var currentScanTarget = null;';
            html += 'var codeReader = null;';

            // Find bin by name
            html += 'function findBin(binName) {';
            html += '  if (!binName) return null;';
            html += '  var searchName = binName.trim().toUpperCase();';
            html += '  for (var i = 0; i < receiveBins.length; i++) {';
            html += '    if (receiveBins[i].name.toUpperCase() === searchName) return receiveBins[i];';
            html += '  }';
            html += '  return null;';
            html += '}';

            // Validate bin input
            html += 'function validateBinInput(input) {';
            html += '  var bin = findBin(input.value);';
            html += '  var idField = document.getElementById(input.id + "_id");';
            html += '  var displayField = document.getElementById(input.id + "_display");';
            html += '  if (bin) {';
            html += '    input.value = bin.name;';
            html += '    if (idField) idField.value = bin.id;';
            html += '    input.classList.remove("invalid");';
            html += '    input.classList.add("valid");';
            html += '    if (displayField) { displayField.textContent = "✓ " + bin.name; displayField.className = "bin-display-sm valid"; }';
            html += '    return true;';
            html += '  } else if (input.value.trim()) {';
            html += '    if (idField) idField.value = "";';
            html += '    input.classList.remove("valid");';
            html += '    input.classList.add("invalid");';
            html += '    if (displayField) { displayField.textContent = "✕ Invalid bin"; displayField.className = "bin-display-sm invalid"; }';
            html += '    return false;';
            html += '  } else {';
            html += '    if (idField) idField.value = "";';
            html += '    input.classList.remove("valid", "invalid");';
            html += '    if (displayField) { displayField.textContent = ""; displayField.className = "bin-display-sm"; }';
            html += '    return false;';
            html += '  }';
            html += '}';

            // Bulk bin validation
            html += 'function validateBulkBin() {';
            html += '  var input = document.getElementById("bulkBin");';
            html += '  var bin = findBin(input.value);';
            html += '  var displayField = document.getElementById("bulkBinDisplay");';
            html += '  if (bin) {';
            html += '    input.value = bin.name;';
            html += '    input.classList.remove("invalid");';
            html += '    input.classList.add("valid");';
            html += '    displayField.textContent = "✓ " + bin.name;';
            html += '    displayField.className = "bin-display valid";';
            html += '    return bin;';
            html += '  } else if (input.value.trim()) {';
            html += '    input.classList.remove("valid");';
            html += '    input.classList.add("invalid");';
            html += '    displayField.textContent = "✕ Invalid bin";';
            html += '    displayField.className = "bin-display invalid";';
            html += '    return null;';
            html += '  }';
            html += '  return null;';
            html += '}';

            // Apply bulk bin
            html += 'document.getElementById("applyBulkBtn").onclick = function() {';
            html += '  var bin = validateBulkBin();';
            html += '  if (bin) {';
            html += '    document.querySelectorAll(".item-bin").forEach(function(input) {';
            html += '      input.value = bin.name;';
            html += '      validateBinInput(input);';
            html += '    });';
            html += '  } else {';
            html += '    alert("Please enter a valid bin first");';
            html += '  }';
            html += '};';

            // Clear All button
            html += 'document.getElementById("clearAllBtn").onclick = function() {';
            html += '  document.querySelectorAll(".item-bin").forEach(function(input) {';
            html += '    input.value = "";';
            html += '    var idField = document.getElementById(input.id + "_id");';
            html += '    var displayField = document.getElementById(input.id + "_display");';
            html += '    if (idField) idField.value = "";';
            html += '    if (displayField) { displayField.textContent = ""; displayField.className = "bin-display-sm"; }';
            html += '    input.classList.remove("valid", "invalid");';
            html += '  });';
            html += '  document.getElementById("bulkBin").value = "";';
            html += '  document.getElementById("bulkBin").classList.remove("valid", "invalid");';
            html += '  document.getElementById("bulkBinDisplay").textContent = "";';
            html += '  document.getElementById("bulkBinDisplay").className = "bin-display";';
            html += '};';

            // Bulk bin dropdown
            html += 'function toggleBulkDropdown() {';
            html += '  var dd = document.getElementById("bulkBinDropdown");';
            html += '  if (dd.classList.contains("show")) { dd.classList.remove("show"); return; }';
            html += '  dd.innerHTML = "";';
            html += '  receiveBins.forEach(function(bin) {';
            html += '    var opt = document.createElement("div");';
            html += '    opt.className = "bin-dropdown-item";';
            html += '    opt.textContent = bin.name;';
            html += '    opt.onclick = function() { document.getElementById("bulkBin").value = bin.name; validateBulkBin(); dd.classList.remove("show"); };';
            html += '    dd.appendChild(opt);';
            html += '  });';
            html += '  dd.classList.add("show");';
            html += '}';

            // Handle Enter key and scan gun input
            html += 'function handleBinKeydown(e, input) {';
            html += '  if (e.key === "Enter") {';
            html += '    e.preventDefault();';
            html += '    if (validateBinInput(input)) { moveToNextInput(input); }';
            html += '  }';
            html += '}';

            // Auto-validate and move on scan (detected by rapid input)
            html += 'var scanTimers = {};';
            html += 'function handleBinInput(input) {';
            html += '  var id = input.id;';
            html += '  if (scanTimers[id]) clearTimeout(scanTimers[id]);';
            html += '  scanTimers[id] = setTimeout(function() {';
            html += '    if (input.value.length >= 2) {';
            html += '      if (validateBinInput(input)) { moveToNextInput(input); }';
            html += '    }';
            html += '  }, 150);';
            html += '}';

            // Move to next input
            html += 'function moveToNextInput(currentInput) {';
            html += '  var inputs = Array.from(document.querySelectorAll(".item-bin"));';
            html += '  var idx = inputs.indexOf(currentInput);';
            html += '  if (idx >= 0 && idx < inputs.length - 1) {';
            html += '    inputs[idx + 1].focus();';
            html += '  }';
            html += '}';

            // Attach event listeners to all bin inputs
            html += 'document.querySelectorAll(".item-bin").forEach(function(input) {';
            html += '  input.addEventListener("keydown", function(e) { handleBinKeydown(e, this); });';
            html += '  input.addEventListener("input", function() { handleBinInput(this); });';
            html += '  input.addEventListener("blur", function() { validateBinInput(this); });';
            html += '});';

            // Bulk bin events
            html += 'document.getElementById("bulkBin").addEventListener("keydown", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); validateBulkBin(); }';
            html += '});';
            html += 'document.getElementById("bulkBin").addEventListener("blur", function() { validateBulkBin(); });';

            // Close dropdown on outside click
            html += 'document.addEventListener("click", function(e) {';
            html += '  if (!e.target.closest(".bin-combo-wrapper")) {';
            html += '    document.getElementById("bulkBinDropdown").classList.remove("show");';
            html += '  }';
            html += '});';

            // Camera Scanner Functions
            html += 'function openBulkScanner() { currentScanTarget = "bulk"; openScanner(); }';
            html += 'function openItemScanner(inputId) { currentScanTarget = inputId; openScanner(); }';

            html += 'function openScanner() {';
            html += '  document.getElementById("scannerModal").classList.add("show");';
            html += '  if (typeof ZXing !== "undefined") {';
            html += '    codeReader = new ZXing.BrowserMultiFormatReader();';
            html += '    codeReader.decodeFromVideoDevice(null, "scannerVideo", function(result, err) {';
            html += '      if (result) {';
            html += '        applyScannedBin(result.text);';
            html += '      }';
            html += '    });';
            html += '  } else {';
            html += '    document.getElementById("manualBinInput").focus();';
            html += '  }';
            html += '}';

            html += 'function closeScanner() {';
            html += '  document.getElementById("scannerModal").classList.remove("show");';
            html += '  if (codeReader) { codeReader.reset(); codeReader = null; }';
            html += '  currentScanTarget = null;';
            html += '}';

            html += 'function applyManualBin() {';
            html += '  var val = document.getElementById("manualBinInput").value;';
            html += '  if (val) applyScannedBin(val);';
            html += '}';

            html += 'function applyScannedBin(binName) {';
            html += '  if (currentScanTarget === "bulk") {';
            html += '    document.getElementById("bulkBin").value = binName;';
            html += '    validateBulkBin();';
            html += '  } else if (currentScanTarget) {';
            html += '    var input = document.getElementById(currentScanTarget);';
            html += '    if (input) {';
            html += '      input.value = binName;';
            html += '      validateBinInput(input);';
            html += '    }';
            html += '  }';
            html += '  closeScanner();';
            html += '  document.getElementById("manualBinInput").value = "";';
            html += '}';

            // Form validation before submit
            html += 'document.getElementById("binAssignForm").onsubmit = function(e) {';
            html += '  var allValid = true;';
            html += '  document.querySelectorAll(".item-bin").forEach(function(input) {';
            html += '    if (!input.value.trim() || !validateBinInput(input)) {';
            html += '      allValid = false;';
            html += '    }';
            html += '  });';
            html += '  if (!allValid) {';
            html += '    e.preventDefault();';
            html += '    alert("Please assign valid bins to all items");';
            html += '    return false;';
            html += '  }';
            html += '  return true;';
            html += '};';

            html += '</script>';

            // Add bin assignment styles
            html += '<style>';
            html += '.bin-combo-wrapper { position: relative; display: flex; gap: 4px; margin-bottom: 6px; width: 100%; box-sizing: border-box; }';
            html += '.bin-scan-input { flex: 1; min-width: 0; padding: 10px 12px; border: 2px solid #e5e7eb; border-radius: 6px; font-size: 14px; box-sizing: border-box; }';
            html += '.bin-scan-input.valid { border-color: #22c55e; background: #f0fdf4; }';
            html += '.bin-scan-input.invalid { border-color: #ef4444; background: #fef2f2; }';
            html += '.bin-dropdown-btn { padding: 10px 14px; background: #1a365d; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; }';
            html += '.bin-camera-btn { padding: 10px 14px; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 16px; }';
            html += '.bin-camera-btn-sm { padding: 8px 10px; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; }';
            html += '.bin-dropdown-list { position: absolute; top: 100%; left: 0; right: 0; background: white; border: 2px solid #e5e7eb; border-radius: 6px; max-height: 180px; overflow-y: auto; display: none; z-index: 100; margin-top: 4px; }';
            html += '.bin-dropdown-list.show { display: block; }';
            html += '.bin-dropdown-item { padding: 10px 12px; cursor: pointer; border-bottom: 1px solid #e5e7eb; font-size: 14px; }';
            html += '.bin-dropdown-item:hover { background: #f0f4f8; }';
            html += '.bin-dropdown-item:last-child { border-bottom: none; }';
            html += '.bin-display { padding: 6px 10px; font-size: 13px; font-weight: 600; border-radius: 4px; margin-top: 4px; }';
            html += '.bin-display.valid { background: #dcfce7; color: #166534; }';
            html += '.bin-display.invalid { background: #fef2f2; color: #dc2626; }';
            html += '.bin-display-sm { font-size: 11px; font-weight: 600; padding: 3px 6px; border-radius: 4px; margin-top: 4px; }';
            html += '.bin-display-sm.valid { background: #dcfce7; color: #166534; }';
            html += '.bin-display-sm.invalid { background: #fef2f2; color: #dc2626; }';
            html += '.bulk-btn-row { display: flex; gap: 6px; margin-top: 6px; }';
            html += '.bulk-btn-row .btn { flex: 1; }';
            html += '.btn-danger-outline { background: white; color: #dc2626; border: 2px solid #dc2626; padding: 10px 14px; border-radius: 6px; font-size: 13px; font-weight: 600; cursor: pointer; }';
            html += '.btn-danger-outline:hover { background: #fef2f2; }';
            html += '.bin-input-wrapper { display: flex; gap: 4px; align-items: center; flex: 1; min-width: 0; }';
            html += '.bin-input-wrapper .bin-scan-input { flex: 1; min-width: 0; padding: 10px; box-sizing: border-box; }';
            html += '.serial-bin-row { display: flex; align-items: center; gap: 8px; padding: 10px; border-bottom: 1px solid #e5e7eb; }';
            html += '.serial-bin-row:last-child { border-bottom: none; }';
            html += '.serial-bin-row .serial-num { flex-shrink: 0; max-width: 120px; overflow: hidden; text-overflow: ellipsis; }';
            html += '.single-bin-row { padding: 10px; }';

            // Scanner modal styles
            html += '.scanner-modal { display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.8); z-index: 1000; }';
            html += '.scanner-modal.show { display: flex; align-items: center; justify-content: center; }';
            html += '.scanner-modal-content { background: white; border-radius: 12px; width: 90%; max-width: 400px; overflow: hidden; }';
            html += '.scanner-header { display: flex; justify-content: space-between; align-items: center; padding: 16px; background: #1a365d; color: white; }';
            html += '.scanner-title { font-weight: 600; font-size: 16px; }';
            html += '.scanner-close { background: none; border: none; color: white; font-size: 24px; cursor: pointer; padding: 0; line-height: 1; }';
            html += '.scanner-body { position: relative; background: black; }';
            html += '.scanner-body video { width: 100%; display: block; }';
            html += '.scanner-overlay { position: absolute; top: 50%; left: 10%; right: 10%; height: 2px; transform: translateY(-50%); }';
            html += '.scanner-line { height: 100%; background: #ef4444; animation: scan 2s linear infinite; }';
            html += '@keyframes scan { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }';
            html += '.scanner-footer { padding: 16px; display: flex; gap: 8px; }';
            html += '.manual-bin-input { flex: 1; padding: 12px; border: 2px solid #e5e7eb; border-radius: 8px; font-size: 16px; }';

            html += '</style>';

            html += getAIStyles();
            html += getFooter();
            response.write(html);
        }

        function processAIBinAssignment(request, response) {
            // Redirect to create IR
            var params = request.parameters;
            var sessionId = params.session_id;

            // Save bin assignments to session
            var aiData = getSession('ai_data_' + sessionId);
            if (!aiData) {
                response.write('<script>alert("Session expired."); window.location.href="' + getSuiteletUrl('ai_upload') + '";</script>');
                return;
            }

            var itemCount = parseInt(params.itemCount) || 0;
            var binAssignments = [];

            for (var i = 0; i < itemCount; i++) {
                var itemId = params['item_' + i];
                var qty = parseFloat(params['qty_' + i]) || 0;
                var line = params['line_' + i];
                var isSerial = params['isSerial_' + i] === '1';

                var assignment = {
                    itemId: itemId,
                    qty: qty,
                    line: line,
                    isSerial: isSerial,
                    bins: []
                };

                if (isSerial) {
                    // Get serial-specific bins
                    var snIdx = 0;
                    while (params['serial_' + i + '_' + snIdx]) {
                        assignment.bins.push({
                            serial: params['serial_' + i + '_' + snIdx],
                            bin: params['bin_' + i + '_' + snIdx] || ''
                        });
                        snIdx++;
                    }
                } else {
                    assignment.bins.push({
                        bin: params['bin_' + i] || '',
                        qty: qty
                    });
                }

                binAssignments.push(assignment);
            }

            aiData.binAssignments = binAssignments;
            setSession('ai_data_' + sessionId, aiData);

            // Create Item Receipt
            try {
                var irId = createItemReceiptFromAI(aiData);

                // Clear session
                clearSession('ai_data_' + sessionId);

                // Redirect to success page
                response.write('<script>window.location.href="' + getSuiteletUrl('ir_details', {ir_id: irId}) + '";</script>');

            } catch (e) {
                log.error('Create IR Error', e);
                response.write('<script>alert("Error creating Item Receipt: ' + e.message.replace(/'/g, "\\'") + '"); window.location.href="' + getSuiteletUrl('ai_assign_bins', {session_id: sessionId}) + '";</script>');
            }
        }

        function createItemReceiptFromAI(aiData) {
            var poId = aiData.validated.po.id;
            var binAssignments = aiData.binAssignments;

            // Transform Item Receipt from PO
            var ir = record.transform({
                fromType: record.Type.PURCHASE_ORDER,
                fromId: poId,
                toType: record.Type.ITEM_RECEIPT,
                isDynamic: true
            });

            // Process each line
            var lineCount = ir.getLineCount({sublistId: 'item'});

            for (var i = 0; i < lineCount; i++) {
                ir.selectLine({sublistId: 'item', line: i});
                var lineItemId = ir.getCurrentSublistValue({sublistId: 'item', fieldId: 'item'});

                // Find matching assignment
                var assignment = null;
                for (var j = 0; j < binAssignments.length; j++) {
                    if (binAssignments[j].itemId == lineItemId) {
                        assignment = binAssignments[j];
                        break;
                    }
                }

                if (assignment) {
                    // Set quantity
                    ir.setCurrentSublistValue({sublistId: 'item', fieldId: 'quantity', value: assignment.qty});

                    // Set bin/inventory details
                    if (assignment.isSerial && assignment.bins.length > 0) {
                        // Handle serialized inventory
                        var invDetailSubrecord = ir.getCurrentSublistSubrecord({
                            sublistId: 'item',
                            fieldId: 'inventorydetail'
                        });

                        // Clear existing lines
                        var detailLineCount = invDetailSubrecord.getLineCount({sublistId: 'inventoryassignment'});
                        for (var d = detailLineCount - 1; d >= 0; d--) {
                            invDetailSubrecord.removeLine({sublistId: 'inventoryassignment', line: d});
                        }

                        // Add serial numbers with bins
                        assignment.bins.forEach(function(binData) {
                            invDetailSubrecord.selectNewLine({sublistId: 'inventoryassignment'});
                            invDetailSubrecord.setCurrentSublistValue({
                                sublistId: 'inventoryassignment',
                                fieldId: 'receiptinventorynumber',
                                value: binData.serial
                            });
                            if (binData.bin) {
                                // Find bin internal ID
                                var binId = findBinId(binData.bin, aiData.locationId);
                                if (binId) {
                                    invDetailSubrecord.setCurrentSublistValue({
                                        sublistId: 'inventoryassignment',
                                        fieldId: 'binnumber',
                                        value: binId
                                    });
                                }
                            }
                            invDetailSubrecord.setCurrentSublistValue({
                                sublistId: 'inventoryassignment',
                                fieldId: 'quantity',
                                value: 1
                            });
                            invDetailSubrecord.commitLine({sublistId: 'inventoryassignment'});
                        });
                    } else if (assignment.bins.length > 0 && assignment.bins[0].bin) {
                        // Non-serialized with bin
                        var binId = findBinId(assignment.bins[0].bin, aiData.locationId);
                        if (binId) {
                            try {
                                var invDetailSubrecord = ir.getCurrentSublistSubrecord({
                                    sublistId: 'item',
                                    fieldId: 'inventorydetail'
                                });
                                invDetailSubrecord.selectNewLine({sublistId: 'inventoryassignment'});
                                invDetailSubrecord.setCurrentSublistValue({
                                    sublistId: 'inventoryassignment',
                                    fieldId: 'binnumber',
                                    value: binId
                                });
                                invDetailSubrecord.setCurrentSublistValue({
                                    sublistId: 'inventoryassignment',
                                    fieldId: 'quantity',
                                    value: assignment.qty
                                });
                                invDetailSubrecord.commitLine({sublistId: 'inventoryassignment'});
                            } catch(e) {
                                // Item might not use bins
                            }
                        }
                    }

                    ir.commitLine({sublistId: 'item'});
                } else {
                    // Not in our list - set qty to 0
                    ir.setCurrentSublistValue({sublistId: 'item', fieldId: 'quantity', value: 0});
                    ir.commitLine({sublistId: 'item'});
                }
            }

            var irId = ir.save({
                enableSourcing: true,
                ignoreMandatoryFields: true
            });
            return irId;
        }

        function findBinId(binName, locationId) {
            try {
                var binSearch = search.create({
                    type: 'bin',
                    filters: [
                        ['binnumber', 'is', binName],
                        'AND',
                        ['location', 'anyof', locationId]
                    ],
                    columns: ['internalid']
                });
                var results = binSearch.run().getRange({start: 0, end: 1});
                if (results.length > 0) {
                    return results[0].id;
                }
            } catch(e) {}
            return null;
        }

        function createAIItemReceipt(request, response) {
            // This is a backup action - main creation happens in processAIBinAssignment
            response.write('<script>window.location.href="' + getSuiteletUrl('receiving_list') + '";</script>');
        }

        function getAIStyles() {
            return '<style>' +
                // AI Upload Page
                '.ai-upload-page{padding:20px 0}' +
                '.ai-header{text-align:center;margin-bottom:24px}' +
                '.ai-header-icon{font-size:48px;margin-bottom:12px}' +
                '.ai-header h2{font-size:24px;color:#1a365d;margin:0 0 8px}' +
                '.ai-header p{color:#6b7280;font-size:14px;margin:0}' +

                // Upload Area
                '.ai-upload-form{background:#fff;border-radius:16px;padding:24px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
                '.upload-area{border:2px dashed #d1d5db;border-radius:12px;padding:40px 20px;text-align:center;cursor:pointer;transition:all .2s}' +
                '.upload-area:active{border-color:#667eea;background:#f5f3ff}' +
                '.upload-icon{font-size:48px;margin-bottom:12px}' +
                '.upload-text{font-size:16px;color:#374151;margin-bottom:4px}' +
                '.upload-hint{font-size:13px;color:#9ca3af}' +

                // File Preview
                '.file-preview{background:#f9fafb;border-radius:12px;padding:16px}' +
                '.preview-header{display:flex;align-items:center;margin-bottom:12px}' +
                '.preview-icon{font-size:20px;margin-right:8px}' +
                '.preview-name{flex:1;font-size:14px;color:#374151;overflow:hidden;text-overflow:ellipsis}' +
                '.preview-remove{background:none;border:none;font-size:20px;color:#9ca3af;cursor:pointer}' +
                '.image-preview{text-align:center}' +
                '.image-preview img{max-height:200px}' +
                '.pdf-icon{font-size:48px;color:#6b7280;padding:20px}' +

                // Processing Overlay
                '.processing-overlay{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;z-index:1000}' +
                '.processing-content{text-align:center;color:#fff}' +
                '.processing-spinner{width:48px;height:48px;border:4px solid rgba(255,255,255,.3);border-top-color:#fff;border-radius:50%;animation:spin 1s linear infinite;margin:0 auto 16px}' +
                '@keyframes spin{to{transform:rotate(360deg)}}' +
                '.processing-text{font-size:18px;margin-bottom:8px}' +
                '.processing-hint{font-size:14px;opacity:.7}' +

                // AI Sections
                '.ai-section{background:#fff;border-radius:16px;padding:20px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
                '.ai-section-header{display:flex;align-items:center;margin-bottom:16px}' +
                '.section-icon{font-size:24px;margin-right:12px}' +
                '.section-title{flex:1;font-size:18px;font-weight:600;color:#1a365d}' +
                '.status-badge{padding:4px 12px;border-radius:20px;font-size:12px;font-weight:600}' +
                '.status-badge.success{background:#dcfce7;color:#166534}' +
                '.status-badge.error{background:#fee2e2;color:#991b1b}' +

                // PO Info Card
                '.po-info-card{background:#f9fafb;border-radius:12px;padding:16px}' +
                '.po-info-row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #e5e7eb}' +
                '.po-info-row:last-child{border-bottom:none}' +
                '.po-info-row .label{color:#6b7280;font-size:14px}' +
                '.po-info-row .value{font-weight:600;color:#1a365d}' +

                // Error Card
                '.error-card{background:#fef2f2;border-radius:12px;padding:20px;text-align:center}' +
                '.error-card .error-icon{font-size:32px;margin-bottom:8px}' +
                '.error-card .error-text{color:#991b1b;font-size:16px;margin-bottom:8px}' +
                '.error-card .extracted-value{color:#6b7280;font-size:13px}' +

                // AI Items List
                '.ai-items-list{display:flex;flex-direction:column;gap:12px}' +
                '.ai-item-card{background:#f9fafb;border-radius:12px;padding:16px;border-left:4px solid #d1d5db}' +
                '.ai-item-card.valid{border-left-color:#22c55e}' +
                '.ai-item-card.has-warning{border-left-color:#f59e0b}' +
                '.ai-item-card.has-error{border-left-color:#ef4444}' +
                '.ai-item-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}' +
                '.item-num{font-weight:600;color:#6b7280}' +
                '.match-badge{padding:2px 8px;border-radius:10px;font-size:11px;font-weight:600}' +
                '.match-badge.success{background:#dcfce7;color:#166534}' +
                '.match-badge.error{background:#fee2e2;color:#991b1b}' +
                '.ai-item-body .item-row{display:flex;justify-content:space-between;padding:6px 0}' +
                '.ai-item-body .label{color:#6b7280;font-size:13px}' +
                '.ai-item-body .value{color:#374151;font-size:13px}' +
                '.ai-item-body .value.qty{font-weight:700;font-size:16px;color:#1a365d}' +
                '.matched-info{background:#ecfdf5;border-radius:8px;padding:12px;margin-top:12px}' +

                // Serial Tags
                '.serial-section{margin-top:12px;padding-top:12px;border-top:1px solid #e5e7eb}' +
                '.serial-header{font-size:13px;font-weight:600;color:#374151;margin-bottom:8px}' +
                '.serial-tags{display:flex;flex-wrap:wrap;gap:6px}' +
                '.serial-tag{background:#e0e7ff;color:#3730a3;padding:4px 10px;border-radius:6px;font-size:12px;font-family:monospace}' +

                // Editable Fields
                '.edit-section{margin-top:12px;padding-top:12px;border-top:1px solid #e5e7eb}' +
                '.edit-row{display:flex;align-items:center;gap:10px;margin-bottom:8px}' +
                '.edit-label{font-size:13px;color:#6b7280;min-width:60px}' +
                '.qty-edit-wrapper{display:flex;align-items:center;gap:4px}' +
                '.qty-btn{width:32px;height:32px;border:1px solid #d1d5db;background:#fff;border-radius:6px;font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center}' +
                '.qty-btn:active{background:#f3f4f6}' +
                '.qty-input{width:60px;height:32px;text-align:center;border:1px solid #d1d5db;border-radius:6px;font-size:14px;font-weight:600}' +
                '.qty-hint{font-size:11px;color:#9ca3af}' +
                '.field-error{color:#dc2626;font-size:12px;margin-top:4px}' +

                // Serial Edit Section
                '.serial-edit-section{margin-top:12px;padding-top:12px;border-top:1px solid #e5e7eb}' +
                '.serial-edit-header{display:flex;align-items:center;gap:8px;margin-bottom:8px}' +
                '.serial-edit-title{font-size:13px;font-weight:600;color:#374151}' +
                '.serial-count{font-size:12px;color:#6b7280}' +
                '.serial-edit-list{display:flex;flex-direction:column;gap:6px;margin-bottom:8px}' +
                '.serial-edit-item{display:flex;align-items:center;gap:4px}' +
                '.serial-input{flex:1;padding:8px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;font-family:monospace}' +
                '.serial-remove-btn{width:28px;height:28px;border:none;background:#fee2e2;color:#dc2626;border-radius:6px;cursor:pointer;font-size:14px}' +
                '.btn-add-serial{width:100%;padding:8px;border:1px dashed #d1d5db;background:#f9fafb;border-radius:6px;color:#6b7280;font-size:13px;cursor:pointer}' +
                '.btn-add-serial:hover{background:#f3f4f6;border-color:#9ca3af}' +

                // Warnings/Errors
                '.item-errors,.item-warnings{margin-top:12px;padding:12px;border-radius:8px}' +
                '.item-errors{background:#fef2f2}' +
                '.item-warnings{background:#fffbeb}' +
                '.error-line{color:#991b1b;font-size:13px;margin-bottom:4px}' +
                '.warning-line{color:#92400e;font-size:13px;margin-bottom:4px}' +
                '.warning-text{color:#92400e;font-size:13px;margin-top:8px}' +

                // AI Actions
                '.ai-actions{margin-top:24px;display:flex;flex-direction:column;gap:12px}' +
                '.btn-block{display:block;width:100%;text-align:center}' +
                '.btn-icon{margin-right:8px}' +
                '.btn-outline{background:#fff;border:2px solid #d1d5db;color:#374151}' +

                // Bulk Bin Section
                '.bulk-bin-section{background:#f0f9ff;border-radius:12px;padding:14px;margin-bottom:16px}' +
                '.bulk-bin-header{display:flex;align-items:center;margin-bottom:10px}' +
                '.bulk-icon{font-size:20px;margin-right:8px}' +
                '.bulk-title{font-size:14px;font-weight:600;color:#1a365d}' +
                '.bulk-bin-body{display:flex;flex-direction:column;gap:8px}' +
                '.bulk-bin-body .bin-input{width:100%}' +
                '.bulk-bin-actions{display:flex;gap:8px;margin-top:10px}' +
                '.bulk-bin-actions button{flex:1}' +

                // Bin Items List
                '.bin-items-list{display:flex;flex-direction:column;gap:10px}' +
                '.bin-item-card{background:#fff;border-radius:10px;padding:12px;box-shadow:0 2px 6px rgba(0,0,0,.06)}' +
                '.bin-item-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}' +
                '.bin-item-name{font-size:14px;font-weight:600;color:#1a365d}' +
                '.bin-item-qty{font-size:13px;color:#6b7280}' +

                // Bin Input
                '.bin-input{width:100%;padding:12px;border:2px solid #e5e7eb;border-radius:8px;font-size:14px;outline:none;box-sizing:border-box}' +
                '.bin-input:focus{border-color:#667eea}' +

                // Serial Bins
                '.serial-bins{display:flex;flex-direction:column;gap:8px}' +
                '.serial-bin-row{display:flex;align-items:center;gap:8px}' +
                '.serial-bin-row .serial-num{flex:0 0 auto;max-width:120px;font-family:monospace;font-size:12px;color:#374151;background:#f3f4f6;padding:6px 10px;border-radius:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
                '.serial-bin-row .bin-input{flex:1;min-width:0}' +
                '.serial-bin-row .bin-input-wrapper{flex:1;min-width:0;display:flex;gap:4px}' +
                '.single-bin-row{margin-top:8px}' +

                '</style>';
        }

        function renderComingSoon(response, module) {
            var moduleNames = {
                'fulfillment': 'Order Fulfillment',
                'returns': 'Return Management'
            };
            var moduleName = moduleNames[module] || module;

            var html = getHeader(moduleName, null, false);

            html += '<div class="coming-soon-page">';
            html += '<div class="coming-soon-icon">🚧</div>';
            html += '<h1>Coming Soon</h1>';
            html += '<p>' + moduleName + ' module is under development.</p>';
            html += '<p class="coming-soon-sub">This feature will be available in a future update.</p>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-primary btn-lg">Back to Home</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== SHIPPING MODULE ====================

        function renderShippingStart(response) {
            // Check for existing module session or global location
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    // Use global location - set to module session and redirect
                    setSession('shipping_location', {
                        id: globalLoc.id,
                        name: globalLoc.name,
                        timestamp: new Date().getTime()
                    });
                    response.write('<script>window.location.href="' + getSuiteletUrl('shipping_dashboard') + '";</script>');
                    return;
                }
            } else {
                // Already have module session, go to dashboard
                response.write('<script>window.location.href="' + getSuiteletUrl('shipping_dashboard') + '";</script>');
                return;
            }

            // No location set - show selection page
            var html = getHeader('Shipping', null, true);

            html += '<div class="page-title">';
            html += '<h1>Shipping</h1>';
            html += '<p>Select your warehouse location to begin</p>';
            html += '</div>';

            html += '<div class="location-selection">';
            html += '<h2>Select Location</h2>';
            html += '<div class="location-grid">';

            var locations = getLocations();
            if (locations.length === 0) {
                html += '<div class="no-locations">No locations available</div>';
            } else {
                locations.forEach(function(loc) {
                    html += '<a href="' + getSuiteletUrl('shipping_location', {location_id: loc.id}) + '" class="location-card">';
                    html += '<div class="location-icon">🏭</div>';
                    html += '<div class="location-name">' + loc.name + '</div>';
                    html += '</a>';
                });
            }

            html += '</div></div>';

            html += getFooter();
            response.write(html);
        }

        function setShippingLocation(response, locationId) {
            if (!locationId) {
                response.write('<script>window.location.href="' + getSuiteletUrl('shipping') + '";</script>');
                return;
            }

            // Get location name
            var locationName = '';
            try {
                var locRecord = record.load({type: record.Type.LOCATION, id: locationId});
                locationName = locRecord.getValue('name');
            } catch(e) {
                log.error('Error loading location', e);
            }

            // Save to session and global location
            setSession('shipping_location', {
                id: locationId,
                name: locationName,
                timestamp: new Date().getTime()
            });
            setGlobalLocation(locationId, locationName);

            // Redirect to shipping dashboard
            response.write('<script>window.location.href="' + getSuiteletUrl('shipping_dashboard') + '";</script>');
        }

        function renderShippingDashboard(response) {
            // Check if location is set - first check module session, then global
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                // Try global location
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    // Use global location and set module session
                    setSession('shipping_location', {
                        id: globalLoc.id,
                        name: globalLoc.name,
                        timestamp: new Date().getTime()
                    });
                    locationSession = globalLoc;
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('shipping') + '";</script>');
                    return;
                }
            }

            var html = getHeader('Shipping', locationSession, true);

            // Location Header (Locked)
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('shipping') + '" class="change-location-btn">Change</a>';
            html += '</div>';

            html += '<div class="page-title">';
            html += '<h1>Shipping</h1>';
            html += '<p>Pick, Pack & Ship orders</p>';
            html += '</div>';

            // Shipping Module Cards
            html += '<div class="modules-section">';
            html += '<h2>Select Option</h2>';
            html += '<div class="modules-grid">';

            // Picking Module
            html += '<a href="' + getSuiteletUrl('picking') + '" class="module-card active">';
            html += '<div class="module-icon">📋</div>';
            html += '<div class="module-name">Picking</div>';
            html += '<div class="module-desc">Pick items from bins</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Packing Module
            html += '<a href="' + getSuiteletUrl('packing') + '" class="module-card active">';
            html += '<div class="module-icon">📦</div>';
            html += '<div class="module-name">Packing</div>';
            html += '<div class="module-desc">Pack orders for shipping</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Ship Module
            html += '<a href="' + getSuiteletUrl('ship') + '" class="module-card active">';
            html += '<div class="module-icon">🚚</div>';
            html += '<div class="module-name">Shipping</div>';
            html += '<div class="module-desc">Generate labels & ship</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            html += '</div></div>';

            // Quick Stats for Shipping
            html += '<div class="quick-stats">';
            html += '<h2>Shipping Overview</h2>';
            var stats = getShippingStats(locationSession.id);
            html += '<div class="stats-row">';
            html += '<div class="stat-item"><span class="stat-num">' + stats.pendingPick + '</span><span class="stat-label">Pending Pick</span></div>';
            html += '<div class="stat-item"><span class="stat-num">' + stats.pendingPack + '</span><span class="stat-label">Pending Pack</span></div>';
            html += '<div class="stat-item"><span class="stat-num">' + stats.readyToShip + '</span><span class="stat-label">Ready to Ship</span></div>';
            html += '</div></div>';

            html += getFooter();
            response.write(html);
        }

        function getShippingStats(locationId) {
            // Placeholder - will be implemented with actual data later
            return {
                pendingPick: 0,
                pendingPack: 0,
                readyToShip: 0
            };
        }

        function redirectToPicking(response) {
            // Check if location is set - first check module session, then global
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    setSession('shipping_location', {
                        id: globalLoc.id,
                        name: globalLoc.name,
                        timestamp: new Date().getTime()
                    });
                    locationSession = globalLoc;
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('shipping') + '";</script>');
                    return;
                }
            }

            // Redirect to picking suitelet with location
            var pickingUrl = url.resolveScript({
                scriptId: 'customscript_wms_new_picking_sl',
                deploymentId: 'customdeploy_wms_new_picking_sl',
                params: {
                    location_id: locationSession.id,
                    location_name: locationSession.name
                }
            });
            response.write('<script>window.location.href="' + pickingUrl + '";</script>');
        }

      function renderPackingPage(response, params) {
            // Check if location is set - first check module session, then global
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    setSession('shipping_location', {
                        id: globalLoc.id,
                        name: globalLoc.name,
                        timestamp: new Date().getTime()
                    });
                    locationSession = globalLoc;
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('shipping') + '";</script>');
                    return;
                }
            }

            // Redirect to packing suitelet with location
            var packingUrl = url.resolveScript({
                scriptId: 'customscript_wms_packing_sl',
                deploymentId: 'customdeploy_wms_packing_sl',
                params: {
                    location_id: locationSession.id,
                    location_name: locationSession.name
                }
            });
            response.write('<script>window.location.href="' + packingUrl + '";</script>');
        }

        function renderShipPage(response, params) {
            // Check if location is set - first check module session, then global
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    setSession('shipping_location', {
                        id: globalLoc.id,
                        name: globalLoc.name,
                        timestamp: new Date().getTime()
                    });
                    locationSession = globalLoc;
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('shipping') + '";</script>');
                    return;
                }
            }

            var html = getHeader('Ship', locationSession, true);

            // Location bar with back to dashboard
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('shipping_dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="page-content">';
            html += '<div class="empty-state">';
            html += '<div class="empty-icon">🚚</div>';
            html += '<h2>Shipping Module</h2>';
            html += '<p>Ready to implement shipping functionality.</p>';
            html += '</div>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== RECEIVING MODULE ====================
        function renderReceivingStart(response) {
            // Check for existing module session or global location
            var locationSession = getSession('receiving_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    // Use global location - set to module session and redirect
                    setSession('receiving_location', {
                        id: globalLoc.id,
                        name: globalLoc.name,
                        timestamp: new Date().getTime()
                    });
                    response.write('<script>window.location.href="' + getSuiteletUrl('receiving_list') + '";</script>');
                    return;
                }
            } else {
                // Already have module session, go to PO list
                response.write('<script>window.location.href="' + getSuiteletUrl('receiving_list') + '";</script>');
                return;
            }

            // No location set - show selection page
            var html = getHeader('Receiving', null, true);

            html += '<div class="page-title">';
            html += '<h1>Receiving</h1>';
            html += '<p>Select your warehouse location to begin</p>';
            html += '</div>';

            html += '<div class="location-selection">';
            html += '<h2>Select Location</h2>';
            html += '<div class="location-grid">';

            var locations = getLocations();
            if (locations.length === 0) {
                html += '<div class="no-locations">No locations available</div>';
            } else {
                locations.forEach(function(loc) {
                    html += '<a href="' + getSuiteletUrl('receiving_location', {location_id: loc.id}) + '" class="location-card">';
                    html += '<div class="location-icon">🏭</div>';
                    html += '<div class="location-name">' + loc.name + '</div>';
                    html += '</a>';
                });
            }

            html += '</div></div>';

            html += getFooter();
            response.write(html);
        }

        function setReceivingLocation(response, locationId) {
            if (!locationId) {
                response.write('<script>window.location.href="' + getSuiteletUrl('receiving') + '";</script>');
                return;
            }

            // Get location name
            var locationName = '';
            try {
                var locRecord = record.load({type: record.Type.LOCATION, id: locationId});
                locationName = locRecord.getValue('name');
            } catch(e) {
                log.error('Error loading location', e);
            }

            // Save to session and global location
            setSession('receiving_location', {
                id: locationId,
                name: locationName,
                timestamp: new Date().getTime()
            });
            setGlobalLocation(locationId, locationName);

            // Redirect to PO list
            response.write('<script>window.location.href="' + getSuiteletUrl('receiving_list') + '";</script>');
        }

        function clearReceivingLocation(response) {
            // Just show location selection page without clearing existing session
            // User can go back and keep existing location, or select new one
            renderReceivingLocationSelection(response);
        }

        function renderReceivingLocationSelection(response) {
            var html = getHeader('Receiving', null, true);

            // Back button to return to list with existing location
            html += '<div class="back-bar" style="padding:16px;">';
            html += '<a href="' + getSuiteletUrl('receiving_list') + '" style="color:#3b82f6;text-decoration:none;font-size:14px;">← Back to Receiving</a>';
            html += '</div>';

            html += '<div class="page-title">';
            html += '<h1>Change Location</h1>';
            html += '<p>Select a new warehouse location</p>';
            html += '</div>';

            html += '<div class="location-selection">';
            html += '<div class="location-grid">';

            var locations = getLocations();
            if (locations.length === 0) {
                html += '<div class="no-locations">No locations available</div>';
            } else {
                locations.forEach(function(loc) {
                    html += '<a href="' + getSuiteletUrl('receiving_location', {location_id: loc.id}) + '" class="location-card">';
                    html += '<div class="location-icon">🏭</div>';
                    html += '<div class="location-name">' + loc.name + '</div>';
                    html += '</a>';
                });
            }

            html += '</div></div>';

            html += getFooter();
            response.write(html);
        }

        function renderReceivingList(response, params) {
            // Check if location is set - first check module session, then global
            var locationSession = getSession('receiving_location');
            if (!locationSession || !locationSession.id) {
                // Try global location
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    setSession('receiving_location', {
                        id: globalLoc.id,
                        name: globalLoc.name,
                        timestamp: new Date().getTime()
                    });
                    locationSession = globalLoc;
                }
            }
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('receiving') + '";</script>');
                return;
            }

            var page = parseInt(params.page) || 1;
            var searchQuery = params.q || '';

            var html = getHeader('Receiving', locationSession, true);

            // Location Header (Locked)
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('clear_receiving_location') + '" class="change-location-btn">Change</a>';
            html += '</div>';

            // AI Packing Slip Upload Button
            html += '<div class="ai-upload-banner">';
            html += '<a href="' + getSuiteletUrl('ai_upload') + '" class="ai-upload-btn">';
            html += '<span class="ai-icon">🤖</span>';
            html += '<div class="ai-btn-text">';
            html += '<div class="ai-btn-title">AI Packing Slip</div>';
            html += '<div class="ai-btn-desc">Upload PDF/Image to auto-capture PO details</div>';
            html += '</div>';
            html += '<span class="ai-arrow">→</span>';
            html += '</a>';
            html += '</div>';

            // Search Bar
            html += '<div class="search-bar">';
            html += '<form action="/app/site/hosting/scriptlet.nl" method="GET" class="search-form">';
            html += '<input type="hidden" name="script" value="customscript_wms_suitelet">';
            html += '<input type="hidden" name="deploy" value="customdeploy_wms_suitelet">';
            html += '<input type="hidden" name="action" value="receiving_list">';
            html += '<div class="search-input-group">';
            html += '<span class="search-icon">🔍</span>';
            html += '<input type="text" name="q" value="' + escapeHtml(searchQuery) + '" class="search-input" placeholder="Search PO# or scan barcode...">';
            html += '<button type="submit" class="search-btn">Search</button>';
            html += '</div>';
            html += '</form>';
            html += '</div>';

            // Build PO search
            // PO Statuses: A=Pending Approval, B=Pending Receipt, D=Partially Received, E=Pending Billing/Partially Received
            // Exclude F=Pending Bill (fully received) and closed statuses
            // Search at line level for location, then group by PO for unique results
            var poFilters = [
                ['status', 'anyof', 'PurchOrd:A', 'PurchOrd:B', 'PurchOrd:D', 'PurchOrd:E'],
                'AND',
                ['location', 'anyof', locationSession.id],
                'AND',
                ['mainline', 'is', 'F'],
                'AND',
                ['taxline', 'is', 'F'],
                'AND',
                ['cogs', 'is', 'F']
            ];

            if (searchQuery) {
                poFilters.push('AND', ['tranid', 'contains', searchQuery]);
            }

            // Get unique POs with GROUP BY
            var poSearch = search.create({
                type: search.Type.PURCHASE_ORDER,
                filters: poFilters,
                columns: [
                    search.createColumn({name: 'internalid', summary: search.Summary.GROUP}),
                    search.createColumn({name: 'tranid', summary: search.Summary.GROUP, sort: search.Sort.DESC}),
                    search.createColumn({name: 'trandate', summary: search.Summary.GROUP}),
                    search.createColumn({name: 'status', summary: search.Summary.GROUP})
                ]
            });

            // Get all results first for counting and pagination
            var allPOs = [];
            poSearch.run().each(function(r) {
                var poId = r.getValue({name: 'internalid', summary: search.Summary.GROUP});
                allPOs.push({
                    id: poId,
                    tranid: r.getValue({name: 'tranid', summary: search.Summary.GROUP}),
                    entity: '', // Will get vendor separately
                    trandate: r.getValue({name: 'trandate', summary: search.Summary.GROUP}),
                    status: r.getText({name: 'status', summary: search.Summary.GROUP})
                });
                return true;
            });

            // Get vendor names for each PO (from mainline)
            if (allPOs.length > 0) {
                var poIds = allPOs.map(function(p) { return p.id; });
                var vendorSearch = search.create({
                    type: search.Type.PURCHASE_ORDER,
                    filters: [
                        ['internalid', 'anyof', poIds],
                        'AND',
                        ['mainline', 'is', 'T']
                    ],
                    columns: ['internalid', 'entity']
                });
                var vendorMap = {};
                vendorSearch.run().each(function(r) {
                    vendorMap[r.id] = r.getText('entity');
                    return true;
                });
                allPOs.forEach(function(po) {
                    po.entity = vendorMap[po.id] || '';
                });
            }

            var totalCount = allPOs.length;
            var totalPages = Math.ceil(totalCount / ITEMS_PER_PAGE);
            var startIndex = (page - 1) * ITEMS_PER_PAGE;
            var results = allPOs.slice(startIndex, startIndex + ITEMS_PER_PAGE);

            // Results Header
            html += '<div class="results-header">';
            html += '<span class="results-count">' + totalCount + ' Purchase Order' + (totalCount !== 1 ? 's' : '') + '</span>';
            if (searchQuery) {
                html += '<a href="' + getSuiteletUrl('receiving_list') + '" class="clear-search">Clear</a>';
            }
            html += '</div>';

            // PO List
            html += '<div class="po-list">';

            if (results.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">📦</div>';
                html += '<div class="empty-text">No purchase orders found</div>';
                if (searchQuery) {
                    html += '<a href="' + getSuiteletUrl('receiving_list') + '" class="btn btn-secondary">Clear Search</a>';
                }
                html += '</div>';
            } else {
                results.forEach(function(po) {
                    // Check if has draft
                    var hasDraft = getDraftData(po.id) !== null;

                    html += '<a href="' + getSuiteletUrl('receive_po', {po_id: po.id}) + '" class="po-card' + (hasDraft ? ' has-draft' : '') + '">';
                    html += '<div class="po-main">';
                    html += '<div class="po-number">' + po.tranid + '</div>';
                    html += '<div class="po-vendor">' + po.entity + '</div>';
                    html += '</div>';
                    html += '<div class="po-meta">';
                    html += '<div class="po-date">' + po.trandate + '</div>';
                    if (hasDraft) {
                        html += '<div class="draft-badge">Draft Saved</div>';
                    }
                    html += '</div>';
                    html += '<div class="po-arrow">→</div>';
                    html += '</a>';
                });
            }

            html += '</div>';

            // Pagination
            if (totalPages > 1) {
                html += '<div class="pagination">';
                html += '<div class="pagination-info">Page ' + page + ' of ' + totalPages + '</div>';
                html += '<div class="pagination-buttons">';
                if (page > 1) {
                    html += '<a href="' + getSuiteletUrl('receiving_list', {page: page - 1, q: searchQuery}) + '" class="btn btn-secondary">← Prev</a>';
                }
                if (page < totalPages) {
                    html += '<a href="' + getSuiteletUrl('receiving_list', {page: page + 1, q: searchQuery}) + '" class="btn btn-primary">Next →</a>';
                }
                html += '</div></div>';
            }

            html += getFooter();
            response.write(html);
        }

        function renderReceivePO(response, poId) {
            // Check if location is set
            var locationSession = getSession('receiving_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('receiving') + '";</script>');
                return;
            }

            var poRecord = record.load({type: record.Type.PURCHASE_ORDER, id: poId});
            var draftData = getDraftData(poId) || {};
            var receiveBins = getBinsByType(locationSession.id, '1');
            var hasBins = receiveBins.length > 0;

            // Build PO line items data
            var lineCount = poRecord.getLineCount({sublistId: 'item'});
            var poLineItems = [];
            for (var i = 0; i < lineCount; i++) {
                var orderedQty = poRecord.getSublistValue({sublistId: 'item', fieldId: 'quantity', line: i});
                var receivedQty = poRecord.getSublistValue({sublistId: 'item', fieldId: 'quantityreceived', line: i}) || 0;
                var pendingQty = orderedQty - receivedQty;
                var itemId = poRecord.getSublistValue({sublistId: 'item', fieldId: 'item', line: i});
                var itemText = poRecord.getSublistText({sublistId: 'item', fieldId: 'item', line: i});

                if (pendingQty <= 0) continue;

                var itemDetails = getItemInventoryDetails(itemId);
                var itemUsesBins = itemDetails.useBins && hasBins;

                poLineItems.push({
                    lineIndex: i,
                    itemId: itemId,
                    itemText: itemText,
                    isSerialized: itemDetails.isSerialized,
                    isLot: itemDetails.isLot,
                    usesBins: itemUsesBins,
                    pendingQty: pendingQty,
                    orderedQty: orderedQty,
                    receivedQty: receivedQty
                });
            }

            var html = getHeader('Receive PO', locationSession, true);

            // Location Header
            html += '<div class="locked-location-bar fixed">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<span class="locked-badge">🔒</span>';
            html += '</div>';

            // PO Header + Summary Button
            html += '<div class="top-bar">';
            html += '<div class="po-info">';
            html += '<span class="po-num">' + poRecord.getValue('tranid') + '</span>';
            html += '<span class="po-vendor">' + poRecord.getText('entity') + '</span>';
            html += '</div>';
            html += '<button type="button" class="btn-summary" onclick="showSummary()" id="summaryBtn">';
            html += '<span class="badge" id="itemCount">0</span> View Summary';
            html += '</button>';
            html += '</div>';

            // Hidden form
            html += '<form method="POST" action="' + getSuiteletUrl('receive_po', {po_id: poId}) + '" id="receiveForm" style="display:none;">';
            html += '<input type="hidden" name="po_id" value="' + poId + '">';
            html += '<input type="hidden" name="line_count" value="' + lineCount + '">';
            html += '<div id="formData"></div>';
            html += '</form>';

            // ==================== STEP 1: SCAN ITEM ====================
            html += '<div class="scan-page" id="page_item">';
            html += '<div class="scan-header">SCAN ITEM</div>';
            html += '<div class="scan-body">';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="itemInput" class="main-input" placeholder="Scan item barcode..." autofocus autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openBarcodeScanner()" title="Scan barcode from camera">📷</button>';
            html += '</div>';
            html += '<input type="file" id="barcodeImageInput" accept="image/*" capture="environment" style="display:none;" onchange="processBarcodeImage(this)">';
            html += '<div class="feedback" id="itemFeedback"></div>';
            // Item list - clickable
            html += '<div class="item-list-header">Or select from list:</div>';
            html += '<div class="item-list" id="itemList">';
            for (var j = 0; j < poLineItems.length; j++) {
                var pItem = poLineItems[j];
                var typeTag = '';
                if (pItem.isSerialized) typeTag = '<span class="tag serial">Serial</span>';
                else if (pItem.isLot) typeTag = '<span class="tag lot">Lot</span>';
                if (pItem.usesBins) typeTag += '<span class="tag bin">Bin</span>';
                html += '<div class="item-row" data-idx="' + j + '" onclick="selectItemFromList(' + j + ')">';
                html += '<div class="item-row-main">';
                html += '<span class="item-row-name">' + pItem.itemText + '</span>';
                html += '<span class="item-row-qty" id="itemRowQty_' + j + '">' + pItem.pendingQty + '</span>';
                html += '</div>';
                html += '<div class="item-row-tags">' + typeTag + '<span class="scanned-tag" id="scannedTag_' + j + '" style="display:none;">Scanned</span></div>';
                html += '</div>';
            }
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== STEP 2: SCAN QUANTITY ====================
            html += '<div class="scan-page" id="page_qty" style="display:none;">';
            html += '<div class="scan-header">SCAN QUANTITY</div>';
            html += '<div class="scan-body">';
            html += '<div class="item-card" id="qtyItemCard"></div>';
            html += '<div class="qty-info">';
            html += '<div class="qty-stat"><span class="label">Pending</span><span class="value" id="qtyPending">0</span></div>';
            html += '<div class="qty-stat remaining"><span class="label">Remaining</span><span class="value" id="qtyRemaining">0</span></div>';
            html += '</div>';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="qtyInput" class="main-input" placeholder="Scan or enter quantity..." autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openBarcodeScannerFor(\'qty\')" title="Scan barcode">📷</button>';
            html += '</div>';
            html += '<input type="file" id="barcodeQtyInput" accept="image/*" capture="environment" style="display:none;" onchange="processBarcodeFor(this, \'qty\')">';
            html += '<div class="feedback" id="qtyFeedback"></div>';
            html += '<button type="button" class="btn-clear" onclick="clearAndBackToItem()">Clear All</button>';
            html += '</div>';
            html += '</div>';

            // ==================== STEP 3: SCAN SERIAL + BIN ====================
            html += '<div class="scan-page" id="page_serial" style="display:none;">';
            html += '<div class="scan-header" id="serialHeader">SCAN SERIAL NUMBER</div>';
            html += '<div class="scan-body">';
            html += '<div class="item-card" id="serialItemCard"></div>';
            html += '<div class="progress-bar">';
            html += '<div class="progress-fill" id="serialProgress"></div>';
            html += '<span class="progress-text" id="serialProgressText">0/0</span>';
            html += '</div>';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="serialInput" class="main-input" placeholder="Scan serial number..." autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openBarcodeScannerFor(\'serial\')" title="Scan barcode">📷</button>';
            html += '</div>';
            html += '<input type="file" id="barcodeSerialInput" accept="image/*" capture="environment" style="display:none;" onchange="processBarcodeFor(this, \'serial\')">';
            html += '<div class="feedback" id="serialFeedback"></div>';
            // Bin grid for serial items - shows when waiting for bin
            html += '<div class="bin-select-section" id="serialBinSection" style="display:none;">';
            html += '<div class="bin-select-header">Or select bin:</div>';
            html += '<div class="bin-grid">';
            for (var sb = 0; sb < receiveBins.length; sb++) {
                html += '<div class="bin-btn" onclick="selectSerialBin(\'' + receiveBins[sb].id + '\',\'' + escapeHtml(receiveBins[sb].name) + '\')">' + escapeHtml(receiveBins[sb].name) + '</div>';
            }
            html += '</div>';
            html += '</div>';
            html += '<div class="scanned-list" id="scannedSerials"></div>';
            html += '<div class="action-buttons">';
            html += '<button type="button" class="btn-back" onclick="backToQtyFromSerial()">Back to Qty</button>';
            html += '<button type="button" class="btn-clear" onclick="clearSerials()">Clear All</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== STEP 4: SCAN BIN (non-serialized) ====================
            html += '<div class="scan-page" id="page_bin" style="display:none;">';
            html += '<div class="scan-header">SCAN BIN</div>';
            html += '<div class="scan-body">';
            html += '<div class="item-card" id="binItemCard"></div>';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="binInput" class="main-input" placeholder="Scan bin location..." autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openBarcodeScannerFor(\'bin\')" title="Scan barcode">📷</button>';
            html += '</div>';
            html += '<input type="file" id="barcodeBinInput" accept="image/*" capture="environment" style="display:none;" onchange="processBarcodeFor(this, \'bin\')">';
            html += '<div class="feedback" id="binFeedback"></div>';
            html += '<div class="bin-select-section">';
            html += '<div class="bin-select-header">Or select from available bins:</div>';
            html += '<div class="bin-grid" id="binGrid">';
            for (var b = 0; b < receiveBins.length; b++) {
                html += '<div class="bin-btn" onclick="selectBinDirect(\'' + receiveBins[b].id + '\',\'' + escapeHtml(receiveBins[b].name) + '\')">' + escapeHtml(receiveBins[b].name) + '</div>';
            }
            html += '</div>';
            html += '</div>';
            html += '<button type="button" class="btn-back" onclick="backToQty()">Back to Qty</button>';
            html += '</div>';
            html += '</div>';

            // ==================== SUMMARY OVERLAY ====================
            html += '<div class="summary-overlay" id="summaryOverlay" style="display:none;">';
            html += '<div class="summary-panel">';
            html += '<div class="summary-header">';
            html += '<span>Receipt Summary</span>';
            html += '<button type="button" onclick="hideSummary()" class="close-btn">×</button>';
            html += '</div>';
            html += '<div class="summary-body" id="summaryBody"></div>';
            html += '<div class="summary-footer">';
            html += '<button type="button" class="btn-scan-more" onclick="hideSummary()">+ Scan More Items</button>';
            html += '<button type="button" class="btn-create-ir" onclick="submitReceipt()" id="createIrBtn" disabled>Create Item Receipt</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== SUCCESS TOAST ====================
            html += '<div class="success-toast" id="successToast" style="display:none;">';
            html += '<div class="toast-icon">✓</div>';
            html += '<div class="toast-text" id="toastText">Item added!</div>';
            html += '</div>';

            // ==================== CAMERA SCANNER MODAL ====================
            html += '<div class="camera-modal" id="cameraModal" style="display:none;">';
            html += '<div class="camera-modal-content">';
            html += '<div class="camera-header">';
            html += '<span class="camera-title">Scan Barcode</span>';
            html += '<button type="button" class="camera-close" onclick="closeCameraScanner()">×</button>';
            html += '</div>';
            html += '<div class="camera-body">';
            html += '<video id="cameraVideo" autoplay playsinline></video>';
            html += '<div class="camera-overlay"><div class="scan-region"></div></div>';
            html += '<div class="camera-feedback" id="cameraFeedback">Point camera at barcode...</div>';
            html += '</div>';
            html += '<div class="camera-footer">';
            html += '<button type="button" class="camera-btn-option" onclick="switchToGallery()">📁 From Gallery</button>';
            html += '<button type="button" class="camera-btn-option active" onclick="switchToCamera()">📷 Live Camera</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== JAVASCRIPT ====================
            html += '<script>';
            html += 'var poId = "' + poId + '";';
            html += 'var saveUrl = "' + getSuiteletUrl('save_draft') + '";';
            html += 'var poLineItems = ' + JSON.stringify(poLineItems) + ';';
            html += 'var receiveBins = ' + JSON.stringify(receiveBins) + ';';
            html += 'var hasBins = ' + hasBins + ';';
            html += 'var lineCount = ' + lineCount + ';';

            // State
            html += 'var state = {';
            html += '  currentItem: null,';
            html += '  currentQty: 0,';
            html += '  currentLot: "",';
            html += '  serials: [],'; // [{serial, binId, binName}]
            html += '  waitingForBin: false,'; // true when waiting for bin after serial scan
            html += '  pendingSerial: "",'; // serial waiting for bin
            html += '  scannedItems: []'; // completed items
            html += '};';

            // Page navigation
            html += 'function showPage(page) {';
            html += '  document.querySelectorAll(".scan-page").forEach(function(p) { p.style.display = "none"; });';
            html += '  document.getElementById("page_" + page).style.display = "block";';
            // Clear all feedback messages
            html += '  document.querySelectorAll(".feedback").forEach(function(f) { f.textContent = ""; f.className = "feedback"; });';
            html += '  var input = document.querySelector("#page_" + page + " .main-input");';
            html += '  if (input) { setTimeout(function() { input.focus(); input.value = ""; }, 50); }';
            html += '}';

            // ==================== BARCODE SCANNER GUN AUTO-DETECTION ====================
            html += 'var scannerTimers = {};';
            html += 'function setupScannerDetection(inputId, callback) {';
            html += '  var inp = document.getElementById(inputId);';
            html += '  if (!inp) return;';
            html += '  inp.addEventListener("input", function(e) {';
            html += '    var val = this.value.trim();';
            html += '    if (!val) return;';
            html += '    if (scannerTimers[inputId]) clearTimeout(scannerTimers[inputId]);';
            html += '    scannerTimers[inputId] = setTimeout(function() {';
            html += '      var currentVal = inp.value.trim();';
            html += '      if (currentVal && currentVal.length >= 2) {';
            html += '        callback(currentVal);';
            html += '        inp.value = "";';
            html += '      }';
            html += '    }, 100);';
            html += '  });';
            html += '}';

            // ==================== ITEM SCAN ====================
            html += 'document.getElementById("itemInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key !== "Enter") return;';
            html += '  e.preventDefault();';
            html += '  var val = this.value.trim();';
            html += '  if (!val) return;';
            html += '  handleItemScan(val);';
            html += '  this.value = "";';
            html += '});';

            html += 'function handleItemScan(scanVal) {';
            html += '  var fb = document.getElementById("itemFeedback");';
            html += '  var found = findItem(scanVal);';
            html += '  if (!found) {';
            html += '    fb.className = "feedback error";';
            html += '    fb.textContent = "Item not found: " + scanVal;';
            html += '    return;';
            html += '  }';
            html += '  var alreadyScanned = getScannedQty(found.lineIndex);';
            html += '  var remaining = found.pendingQty - alreadyScanned;';
            html += '  if (remaining <= 0) {';
            html += '    fb.className = "feedback error";';
            html += '    fb.textContent = "Fully scanned: " + found.itemText;';
            html += '    return;';
            html += '  }';
            html += '  state.currentItem = found;';
            html += '  state.currentItem.remaining = remaining;';
            html += '  state.currentQty = 0;';
            html += '  state.serials = [];';
            html += '  state.currentLot = "";';
            html += '  fb.className = "feedback success";';
            html += '  fb.textContent = "Found: " + found.itemText;';
            html += '  setupQtyPage();';
            html += '  showPage("qty");';
            html += '}';

            html += 'function findItem(val) {';
            html += '  var search = val.toUpperCase().trim();';
            html += '  for (var i = 0; i < poLineItems.length; i++) {';
            // Exact match on item name
            html += '    if (poLineItems[i].itemText.toUpperCase().trim() === search) return poLineItems[i];';
            html += '  }';
            html += '  return null;';
            html += '}';

            html += 'function getScannedQty(lineIdx) {';
            html += '  var total = 0;';
            html += '  state.scannedItems.forEach(function(it) { if (it.lineIndex === lineIdx) total += it.qty; });';
            html += '  return total;';
            html += '}';

            // Select item from clickable list
            html += 'function selectItemFromList(idx) {';
            html += '  var item = poLineItems[idx];';
            html += '  if (!item) return;';
            html += '  var fb = document.getElementById("itemFeedback");';
            html += '  var alreadyScanned = getScannedQty(item.lineIndex);';
            html += '  var remaining = item.pendingQty - alreadyScanned;';
            html += '  if (remaining <= 0) {';
            html += '    fb.className = "feedback error";';
            html += '    fb.textContent = "Fully scanned: " + item.itemText;';
            html += '    return;';
            html += '  }';
            html += '  state.currentItem = item;';
            html += '  state.currentItem.remaining = remaining;';
            html += '  state.currentQty = 0;';
            html += '  state.serials = [];';
            html += '  state.currentLot = "";';
            html += '  fb.className = "feedback success";';
            html += '  fb.textContent = "Selected: " + item.itemText;';
            html += '  setupQtyPage();';
            html += '  showPage("qty");';
            html += '}';

            // Update item list UI after scanning
            html += 'function updateItemListUI() {';
            html += '  poLineItems.forEach(function(item, idx) {';
            html += '    var scanned = getScannedQty(item.lineIndex);';
            html += '    var remaining = item.pendingQty - scanned;';
            html += '    var qtyEl = document.getElementById("itemRowQty_" + idx);';
            html += '    var tagEl = document.getElementById("scannedTag_" + idx);';
            html += '    var rowEl = document.querySelector(".item-row[data-idx=\\"" + idx + "\\"]");';
            html += '    if (qtyEl) qtyEl.textContent = remaining;';
            html += '    if (tagEl) tagEl.style.display = scanned > 0 ? "inline-block" : "none";';
            html += '    if (rowEl) {';
            html += '      if (remaining <= 0) rowEl.classList.add("fully-scanned");';
            html += '      else rowEl.classList.remove("fully-scanned");';
            html += '    }';
            html += '  });';
            html += '}';

            // ==================== QUANTITY SCAN ====================
            html += 'function setupQtyPage() {';
            html += '  var item = state.currentItem;';
            html += '  var card = "<div class=\\"item-name\\">" + item.itemText + "</div>";';
            html += '  if (item.isSerialized) card += "<span class=\\"tag serial\\">Serialized</span>";';
            html += '  if (item.isLot) card += "<span class=\\"tag lot\\">Lot</span>";';
            html += '  if (item.usesBins) card += "<span class=\\"tag bin\\">Bin Required</span>";';
            html += '  document.getElementById("qtyItemCard").innerHTML = card;';
            html += '  document.getElementById("qtyPending").textContent = item.pendingQty;';
            html += '  document.getElementById("qtyRemaining").textContent = item.remaining;';
            html += '}';

            html += 'document.getElementById("qtyInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key !== "Enter") return;';
            html += '  e.preventDefault();';
            html += '  var val = this.value.trim();';
            html += '  if (!val) return;';
            html += '  handleQtyScan(val);';
            html += '  this.value = "";';
            html += '});';

            html += 'function handleQtyScan(scanVal) {';
            html += '  var fb = document.getElementById("qtyFeedback");';
            html += '  var qty = parseInt(scanVal);';
            html += '  var item = state.currentItem;';
            html += '  if (isNaN(qty) || qty <= 0) {';
            html += '    fb.className = "feedback error";';
            html += '    fb.textContent = "Enter valid quantity";';
            html += '    return;';
            html += '  }';
            html += '  if (qty > item.remaining) {';
            html += '    fb.className = "feedback error";';
            html += '    fb.textContent = "Max allowed: " + item.remaining;';
            html += '    return;';
            html += '  }';
            html += '  state.currentQty = qty;';
            html += '  fb.className = "feedback success";';
            html += '  fb.textContent = "Qty: " + qty;';
            // Lot item - ask for lot number
            html += '  if (item.isLot) {';
            html += '    var lot = prompt("Enter Lot Number:");';
            html += '    if (!lot) { fb.className = "feedback error"; fb.textContent = "Lot number required"; return; }';
            html += '    state.currentLot = lot;';
            html += '  }';
            // Next step based on item type
            html += '  if (item.isSerialized) {';
            html += '    setupSerialPage();';
            html += '    showPage("serial");';
            html += '  } else if (item.usesBins) {';
            html += '    setupBinPage();';
            html += '    showPage("bin");';
            html += '  } else {';
            html += '    completeItem(null, null);';
            html += '  }';
            html += '}';

            html += 'function clearAndBackToItem() {';
            html += '  state.currentItem = null;';
            html += '  state.currentQty = 0;';
            html += '  state.serials = [];';
            html += '  document.getElementById("itemFeedback").textContent = "";';
            html += '  showPage("item");';
            html += '}';

            // ==================== SERIAL + BIN SCAN ====================
            html += 'function setupSerialPage() {';
            html += '  var item = state.currentItem;';
            html += '  var card = "<div class=\\"item-name\\">" + item.itemText + "</div>";';
            html += '  card += "<div class=\\"item-qty\\">Qty: " + state.currentQty + "</div>";';
            html += '  document.getElementById("serialItemCard").innerHTML = card;';
            html += '  state.serials = [];';
            html += '  state.waitingForBin = false;';
            html += '  state.pendingSerial = "";';
            html += '  updateSerialUI();';
            html += '}';

            html += 'function updateSerialUI() {';
            html += '  var total = state.currentQty;';
            html += '  var done = state.serials.length;';
            html += '  var pct = total > 0 ? (done / total * 100) : 0;';
            html += '  document.getElementById("serialProgress").style.width = pct + "%";';
            html += '  document.getElementById("serialProgressText").textContent = done + "/" + total;';
            // Update header and placeholder based on state
            html += '  var header = document.getElementById("serialHeader");';
            html += '  var input = document.getElementById("serialInput");';
            html += '  var binSection = document.getElementById("serialBinSection");';
            html += '  if (state.waitingForBin) {';
            html += '    header.textContent = "SCAN BIN for " + state.pendingSerial;';
            html += '    input.placeholder = "Scan bin location...";';
            html += '    if (binSection && state.currentItem.usesBins) binSection.style.display = "block";';
            html += '  } else {';
            html += '    header.textContent = "SCAN SERIAL NUMBER";';
            html += '    input.placeholder = "Scan serial number...";';
            html += '    if (binSection) binSection.style.display = "none";';
            html += '  }';
            // Render scanned list
            html += '  var list = document.getElementById("scannedSerials");';
            html += '  if (state.serials.length === 0) {';
            html += '    list.innerHTML = "";';
            html += '  } else {';
            html += '    var html = "";';
            html += '    state.serials.forEach(function(s, i) {';
            html += '      html += "<div class=\\"serial-row\\">";';
            html += '      html += "<span class=\\"sn\\">" + s.serial + "</span>";';
            html += '      html += "<span class=\\"bin\\">" + s.binName + "</span>";';
            html += '      html += "</div>";';
            html += '    });';
            html += '    list.innerHTML = html;';
            html += '  }';
            html += '}';

            // Select bin for serial from grid
            html += 'function selectSerialBin(binId, binName) {';
            html += '  if (!state.waitingForBin || !state.pendingSerial) return;';
            html += '  var fb = document.getElementById("serialFeedback");';
            html += '  state.serials.push({serial: state.pendingSerial, binId: binId, binName: binName});';
            html += '  state.waitingForBin = false;';
            html += '  state.pendingSerial = "";';
            html += '  fb.className = "feedback success";';
            html += '  fb.textContent = "Added: " + state.serials[state.serials.length-1].serial + " @ " + binName;';
            html += '  updateSerialUI();';
            html += '  document.getElementById("serialInput").focus();';
            // Check if all done
            html += '  if (state.serials.length >= state.currentQty) {';
            html += '    setTimeout(function() { completeItem(null, null); }, 500);';
            html += '  }';
            html += '}';

            html += 'document.getElementById("serialInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key !== "Enter") return;';
            html += '  e.preventDefault();';
            html += '  var val = this.value.trim();';
            html += '  if (!val) return;';
            html += '  handleSerialInput(val);';
            html += '  this.value = "";';
            html += '});';

            html += 'function handleSerialInput(scanVal) {';
            html += '  var fb = document.getElementById("serialFeedback");';
            html += '  if (state.waitingForBin) {';
            // Expecting bin scan
            html += '    var bin = findBin(scanVal);';
            html += '    if (!bin) {';
            html += '      fb.className = "feedback error";';
            html += '      fb.textContent = "Invalid bin: " + scanVal;';
            html += '      return;';
            html += '    }';
            html += '    state.serials.push({serial: state.pendingSerial, binId: bin.id, binName: bin.name});';
            html += '    state.waitingForBin = false;';
            html += '    state.pendingSerial = "";';
            html += '    fb.className = "feedback success";';
            html += '    fb.textContent = "Added: " + state.serials[state.serials.length-1].serial + " @ " + bin.name;';
            html += '    document.getElementById("serialInput").value = "";';
            html += '    updateSerialUI();';
            // Check if all done
            html += '    if (state.serials.length >= state.currentQty) {';
            html += '      setTimeout(function() { completeItem(null, null); }, 500);';
            html += '    }';
            html += '  } else {';
            // Expecting serial scan
            html += '    if (state.serials.some(function(s) { return s.serial === scanVal; })) {';
            html += '      fb.className = "feedback error";';
            html += '      fb.textContent = "Duplicate: " + scanVal;';
            html += '      return;';
            html += '    }';
            html += '    if (state.serials.length >= state.currentQty) {';
            html += '      fb.className = "feedback error";';
            html += '      fb.textContent = "All " + state.currentQty + " serials scanned";';
            html += '      return;';
            html += '    }';
            // Check if bins required
            html += '    if (state.currentItem.usesBins) {';
            html += '      state.pendingSerial = scanVal;';
            html += '      state.waitingForBin = true;';
            html += '      fb.className = "feedback";';
            html += '      fb.textContent = "Now scan bin for: " + scanVal;';
            html += '      document.getElementById("serialInput").value = "";';
            html += '      updateSerialUI();';
            html += '    } else {';
            // No bins - just add serial
            html += '      state.serials.push({serial: scanVal, binId: "", binName: ""});';
            html += '      fb.className = "feedback success";';
            html += '      fb.textContent = "Added: " + scanVal;';
            html += '      document.getElementById("serialInput").value = "";';
            html += '      updateSerialUI();';
            html += '      if (state.serials.length >= state.currentQty) {';
            html += '        setTimeout(function() { completeItem(null, null); }, 500);';
            html += '      }';
            html += '    }';
            html += '  }';
            html += '}';

            html += 'function clearSerials() {';
            html += '  state.serials = [];';
            html += '  state.waitingForBin = false;';
            html += '  state.pendingSerial = "";';
            html += '  document.getElementById("serialFeedback").textContent = "";';
            html += '  updateSerialUI();';
            html += '}';

            html += 'function backToQtyFromSerial() {';
            html += '  state.serials = [];';
            html += '  state.waitingForBin = false;';
            html += '  document.getElementById("qtyFeedback").textContent = "";';
            html += '  showPage("qty");';
            html += '}';

            // ==================== BIN SCAN (non-serialized) ====================
            html += 'function setupBinPage() {';
            html += '  var item = state.currentItem;';
            html += '  var card = "<div class=\\"item-name\\">" + item.itemText + "</div>";';
            html += '  card += "<div class=\\"item-qty\\">Qty: " + state.currentQty + "</div>";';
            html += '  if (state.currentLot) card += "<div class=\\"item-lot\\">Lot: " + state.currentLot + "</div>";';
            html += '  document.getElementById("binItemCard").innerHTML = card;';
            html += '}';

            html += 'document.getElementById("binInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key !== "Enter") return;';
            html += '  e.preventDefault();';
            html += '  var val = this.value.trim();';
            html += '  if (!val) return;';
            html += '  handleBinScan(val);';
            html += '  this.value = "";';
            html += '});';

            html += 'function handleBinScan(scanVal) {';
            html += '  var fb = document.getElementById("binFeedback");';
            html += '  var bin = findBin(scanVal);';
            html += '  if (!bin) {';
            html += '    fb.className = "feedback error";';
            html += '    fb.textContent = "Invalid bin: " + scanVal;';
            html += '    return;';
            html += '  }';
            html += '  completeItem(bin.id, bin.name);';
            html += '}';

            html += 'function selectBinDirect(binId, binName) {';
            html += '  completeItem(binId, binName);';
            html += '}';

            html += 'function findBin(val) {';
            html += '  var search = val.toUpperCase();';
            html += '  for (var i = 0; i < receiveBins.length; i++) {';
            html += '    if (receiveBins[i].name.toUpperCase() === search) return receiveBins[i];';
            html += '  }';
            html += '  return null;';
            html += '}';

            html += 'function backToQty() {';
            html += '  document.getElementById("qtyFeedback").textContent = "";';
            html += '  showPage("qty");';
            html += '}';

            // ==================== COMPLETE ITEM ====================
            html += 'function completeItem(binId, binName) {';
            html += '  var item = state.currentItem;';
            html += '  var scanned = {';
            html += '    lineIndex: item.lineIndex,';
            html += '    itemId: item.itemId,';
            html += '    itemText: item.itemText,';
            html += '    qty: state.currentQty,';
            html += '    isSerialized: item.isSerialized,';
            html += '    isLot: item.isLot,';
            html += '    usesBins: item.usesBins,';
            html += '    pendingQty: item.pendingQty';
            html += '  };';
            html += '  if (item.isSerialized) {';
            html += '    scanned.serials = state.serials.slice();';
            html += '  } else if (item.usesBins && binId) {';
            html += '    scanned.binAllocations = [{binId: binId, binName: binName, qty: state.currentQty}];';
            html += '  }';
            html += '  if (item.isLot) scanned.lotNumber = state.currentLot;';
            // Merge with existing if same line
            html += '  var existing = state.scannedItems.find(function(s) { return s.lineIndex === item.lineIndex; });';
            html += '  if (existing) {';
            html += '    existing.qty += scanned.qty;';
            html += '    if (scanned.serials) {';
            html += '      existing.serials = (existing.serials || []).concat(scanned.serials);';
            html += '    }';
            html += '    if (scanned.binAllocations) {';
            html += '      existing.binAllocations = existing.binAllocations || [];';
            html += '      var existBin = existing.binAllocations.find(function(b) { return b.binId === binId; });';
            html += '      if (existBin) existBin.qty += scanned.qty;';
            html += '      else existing.binAllocations.push(scanned.binAllocations[0]);';
            html += '    }';
            html += '  } else {';
            html += '    state.scannedItems.push(scanned);';
            html += '  }';
            html += '  updateItemCount();';
            html += '  updateItemListUI();';
            html += '  saveDraft();';
            html += '  showToast(item.itemText + " - " + state.currentQty + " pcs added!");';
            // Reset and go back to item scan
            html += '  state.currentItem = null;';
            html += '  state.currentQty = 0;';
            html += '  state.serials = [];';
            html += '  state.currentLot = "";';
            html += '  document.getElementById("itemFeedback").textContent = "";';
            html += '  showPage("item");';
            html += '}';

            html += 'function updateItemCount() {';
            html += '  var count = state.scannedItems.length;';
            html += '  document.getElementById("itemCount").textContent = count;';
            html += '  document.getElementById("createIrBtn").disabled = count === 0;';
            html += '}';

            html += 'function showToast(msg) {';
            html += '  var toast = document.getElementById("successToast");';
            html += '  document.getElementById("toastText").textContent = msg;';
            html += '  toast.style.display = "flex";';
            html += '  setTimeout(function() { toast.style.display = "none"; }, 2000);';
            html += '}';

            // ==================== SUMMARY ====================
            html += 'function showSummary() {';
            html += '  renderSummary();';
            html += '  document.getElementById("summaryOverlay").style.display = "flex";';
            html += '}';

            html += 'function hideSummary() {';
            html += '  document.getElementById("summaryOverlay").style.display = "none";';
            html += '  document.getElementById("itemInput").focus();';
            html += '}';

            html += 'function renderSummary() {';
            html += '  var body = document.getElementById("summaryBody");';
            html += '  if (state.scannedItems.length === 0) {';
            html += '    body.innerHTML = "<div class=\\"empty\\">No items scanned yet</div>";';
            html += '    return;';
            html += '  }';
            html += '  var html = "";';
            html += '  state.scannedItems.forEach(function(item, idx) {';
            html += '    html += "<div class=\\"sum-item\\">";';
            // Header row - clickable to expand
            html += '    html += "<div class=\\"sum-header\\" onclick=\\"toggleSumDetail(" + idx + ")\\">";';
            html += '    html += "<span class=\\"sum-expand\\" id=\\"sumExpand_" + idx + "\\">+</span>";';
            html += '    html += "<span class=\\"sum-name\\">" + item.itemText + "</span>";';
            html += '    html += "<span class=\\"sum-qty\\">" + item.qty + " pcs</span>";';
            html += '    html += "</div>";';
            // Expandable details section
            html += '    html += "<div class=\\"sum-details\\" id=\\"sumDetail_" + idx + "\\" style=\\"display:none;\\">";';
            // Quantity info
            html += '    html += "<div class=\\"detail-section\\">";';
            html += '    html += "<div class=\\"detail-label\\">Quantity</div>";';
            html += '    html += "<div class=\\"detail-value\\">" + item.qty + " / " + item.pendingQty + " (Pending)</div>";';
            html += '    html += "</div>";';
            // Serial numbers with bins
            html += '    if (item.serials && item.serials.length > 0) {';
            html += '      html += "<div class=\\"detail-section\\">";';
            html += '      html += "<div class=\\"detail-label\\">Serial Numbers (" + item.serials.length + ")</div>";';
            html += '      html += "<div class=\\"serial-detail-list\\">";';
            html += '      item.serials.forEach(function(s) {';
            html += '        html += "<div class=\\"serial-detail-row\\">";';
            html += '        html += "<span class=\\"sn-text\\">" + s.serial + "</span>";';
            html += '        if (s.binName) html += "<span class=\\"bin-text\\">@ " + s.binName + "</span>";';
            html += '        html += "</div>";';
            html += '      });';
            html += '      html += "</div>";';
            html += '      html += "</div>";';
            html += '    }';
            // Bin allocations (non-serialized)
            html += '    if (item.binAllocations && item.binAllocations.length > 0) {';
            html += '      html += "<div class=\\"detail-section\\">";';
            html += '      html += "<div class=\\"detail-label\\">Bin Allocations</div>";';
            html += '      html += "<div class=\\"bin-detail-list\\">";';
            html += '      item.binAllocations.forEach(function(b) {';
            html += '        html += "<div class=\\"bin-detail-row\\">";';
            html += '        html += "<span class=\\"bin-name\\">" + b.binName + "</span>";';
            html += '        html += "<span class=\\"bin-qty\\">" + b.qty + " pcs</span>";';
            html += '        html += "</div>";';
            html += '      });';
            html += '      html += "</div>";';
            html += '      html += "</div>";';
            html += '    }';
            // Lot number
            html += '    if (item.lotNumber) {';
            html += '      html += "<div class=\\"detail-section\\">";';
            html += '      html += "<div class=\\"detail-label\\">Lot Number</div>";';
            html += '      html += "<div class=\\"detail-value\\">" + item.lotNumber + "</div>";';
            html += '      html += "</div>";';
            html += '    }';
            // Remove button
            html += '    html += "<div class=\\"sum-actions\\">";';
            html += '    html += "<button type=\\"button\\" onclick=\\"removeItem(" + idx + ")\\">Remove Item</button>";';
            html += '    html += "</div>";';
            html += '    html += "</div>";'; // end sum-details
            html += '    html += "</div>";'; // end sum-item
            html += '  });';
            html += '  body.innerHTML = html;';
            html += '}';

            // Toggle expand/collapse
            html += 'function toggleSumDetail(idx) {';
            html += '  var detail = document.getElementById("sumDetail_" + idx);';
            html += '  var expand = document.getElementById("sumExpand_" + idx);';
            html += '  if (detail.style.display === "none") {';
            html += '    detail.style.display = "block";';
            html += '    expand.textContent = "-";';
            html += '  } else {';
            html += '    detail.style.display = "none";';
            html += '    expand.textContent = "+";';
            html += '  }';
            html += '}';

            html += 'function removeItem(idx) {';
            html += '  if (!confirm("Remove this item?")) return;';
            html += '  state.scannedItems.splice(idx, 1);';
            html += '  updateItemCount();';
            html += '  updateItemListUI();';
            html += '  renderSummary();';
            html += '  saveDraft();';
            html += '}';

            // ==================== SAVE/SUBMIT ====================
            html += 'function saveDraft() {';
            html += '  var data = {po_id: poId};';
            html += '  state.scannedItems.forEach(function(item) {';
            html += '    var l = item.lineIndex;';
            html += '    data["selected_" + l] = "true";';
            html += '    data["qty_" + l] = item.qty;';
            html += '    data["item_" + l] = item.itemId;';
            html += '    data["itemtype_" + l] = item.isSerialized ? "serial" : (item.isLot ? "lot" : "inventory");';
            html += '    data["usebins_" + l] = item.usesBins ? "true" : "false";';
            html += '    if (item.serials) data["serialbins_" + l] = JSON.stringify(item.serials);';
            html += '    if (item.binAllocations) data["binallocations_" + l] = JSON.stringify(item.binAllocations);';
            html += '    if (item.lotNumber) data["lot_" + l] = item.lotNumber;';
            html += '  });';
            html += '  fetch(saveUrl, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data)}).catch(function(){});';
            html += '}';

            html += 'function submitReceipt() {';
            html += '  var btn = document.getElementById("createIrBtn");';
            html += '  if (btn.disabled) return;';
            html += '  if (state.scannedItems.length === 0) { alert("No items"); return; }';
            html += '  btn.disabled = true;';
            html += '  btn.textContent = "Creating...";';
            html += '  btn.style.opacity = "0.6";';
            html += '  var formData = document.getElementById("formData");';
            html += '  formData.innerHTML = "";';
            html += '  state.scannedItems.forEach(function(item) {';
            html += '    var l = item.lineIndex;';
            html += '    formData.innerHTML += "<input type=\\"hidden\\" name=\\"selected_" + l + "\\" value=\\"on\\">";';
            html += '    formData.innerHTML += "<input type=\\"hidden\\" name=\\"qty_" + l + "\\" value=\\"" + item.qty + "\\">";';
            html += '    formData.innerHTML += "<input type=\\"hidden\\" name=\\"item_" + l + "\\" value=\\"" + item.itemId + "\\">";';
            html += '    formData.innerHTML += "<input type=\\"hidden\\" name=\\"itemtype_" + l + "\\" value=\\"" + (item.isSerialized ? "serial" : (item.isLot ? "lot" : "inventory")) + "\\">";';
            html += '    formData.innerHTML += "<input type=\\"hidden\\" name=\\"usebins_" + l + "\\" value=\\"" + (item.usesBins ? "true" : "false") + "\\">";';
            html += '    if (item.serials) formData.innerHTML += "<input type=\\"hidden\\" name=\\"serialbins_" + l + "\\" value=\\"" + JSON.stringify(item.serials).replace(/"/g, "&quot;") + "\\">";';
            html += '    if (item.binAllocations) formData.innerHTML += "<input type=\\"hidden\\" name=\\"binallocations_" + l + "\\" value=\\"" + JSON.stringify(item.binAllocations).replace(/"/g, "&quot;") + "\\">";';
            html += '    if (item.lotNumber) formData.innerHTML += "<input type=\\"hidden\\" name=\\"lot_" + l + "\\" value=\\"" + item.lotNumber + "\\">";';
            html += '  });';
            html += '  document.getElementById("receiveForm").submit();';
            html += '}';

            // Init from draft
            html += 'function initFromDraft() {';
            html += '  var draft = ' + JSON.stringify(draftData) + ';';
            html += '  if (!draft || Object.keys(draft).length === 0) return;';
            html += '  poLineItems.forEach(function(item) {';
            html += '    var l = item.lineIndex;';
            html += '    var qty = parseInt(draft["qty_" + l]) || 0;';
            // Only add if qty > 0 AND item was actually selected/scanned
            html += '    if (qty > 0 && draft["selected_" + l] === "true") {';
            html += '      var si = {lineIndex: l, itemId: item.itemId, itemText: item.itemText, qty: qty, isSerialized: item.isSerialized, isLot: item.isLot, usesBins: item.usesBins, pendingQty: item.pendingQty};';
            // For serialized, must have serials data
            html += '      if (item.isSerialized) {';
            html += '        if (draft["serialbins_" + l]) { try { si.serials = JSON.parse(draft["serialbins_" + l]); } catch(e){ return; } }';
            html += '        else return;'; // Skip if no serials data for serialized item
            html += '      }';
            // For bin items, must have bin allocations
            html += '      if (!item.isSerialized && item.usesBins) {';
            html += '        if (draft["binallocations_" + l]) { try { si.binAllocations = JSON.parse(draft["binallocations_" + l]); } catch(e){ return; } }';
            html += '        else return;'; // Skip if no bin data for bin item
            html += '      }';
            html += '      if (draft["lot_" + l]) si.lotNumber = draft["lot_" + l];';
            html += '      state.scannedItems.push(si);';
            html += '    }';
            html += '  });';
            html += '  updateItemCount();';
            html += '  updateItemListUI();';
            html += '}';

            html += 'document.addEventListener("DOMContentLoaded", function() {';
            html += '  initFromDraft();';
            html += '  document.getElementById("itemInput").focus();';
            html += '  setupScannerDetection("itemInput", handleItemScan);';
            html += '  setupScannerDetection("qtyInput", handleQtyScan);';
            html += '  setupScannerDetection("serialInput", handleSerialScan);';
            html += '  setupScannerDetection("binInput", handleBinScan);';
            html += '});';

            // Barcode scanning functions
            html += 'function openBarcodeScanner() {';
            html += '  openLiveScanner("item");';
            html += '}';

            html += 'function processBarcodeImage(input) {';
            html += '  if (!input.files || !input.files[0]) return;';
            html += '  var file = input.files[0];';
            html += '  var fb = document.getElementById("itemFeedback");';
            html += '  fb.className = "feedback info";';
            html += '  fb.textContent = "Scanning barcode...";';
            html += '  var reader = new FileReader();';
            html += '  reader.onload = function(e) {';
            html += '    var img = new Image();';
            html += '    img.onload = function() {';
            html += '      scanBarcodeFromImage(img);';
            html += '    };';
            html += '    img.src = e.target.result;';
            html += '  };';
            html += '  reader.readAsDataURL(file);';
            html += '  input.value = "";';
            html += '}';

            html += 'function scanBarcodeFromImage(img) {';
            html += '  var fb = document.getElementById("itemFeedback");';
            html += '  if (typeof BarcodeDetector !== "undefined") {';
            html += '    var detector = new BarcodeDetector({formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"]});';
            html += '    detector.detect(img).then(function(barcodes) {';
            html += '      if (barcodes.length > 0) {';
            html += '        var code = barcodes[0].rawValue;';
            html += '        document.getElementById("itemInput").value = code;';
            html += '        fb.className = "feedback success";';
            html += '        fb.textContent = "Scanned: " + code;';
            html += '        handleItemScan(code);';
            html += '      } else {';
            html += '        fb.className = "feedback error";';
            html += '        fb.textContent = "No barcode found in image. Try again.";';
            html += '      }';
            html += '    }).catch(function(err) {';
            html += '      console.error("Barcode detection error:", err);';
            html += '      fallbackBarcodeDetect(img);';
            html += '    });';
            html += '  } else {';
            html += '    fallbackBarcodeDetect(img);';
            html += '  }';
            html += '}';

            html += 'function fallbackBarcodeDetect(img) {';
            html += '  var fb = document.getElementById("itemFeedback");';
            html += '  if (typeof Quagga === "undefined") {';
            html += '    var script = document.createElement("script");';
            html += '    script.src = "https://cdnjs.cloudflare.com/ajax/libs/quagga/0.12.1/quagga.min.js";';
            html += '    script.onload = function() { runQuaggaDetect(img); };';
            html += '    script.onerror = function() {';
            html += '      fb.className = "feedback error";';
            html += '      fb.textContent = "Barcode scanner not available. Please type manually.";';
            html += '    };';
            html += '    document.head.appendChild(script);';
            html += '  } else {';
            html += '    runQuaggaDetect(img);';
            html += '  }';
            html += '}';

            html += 'function runQuaggaDetect(img) {';
            html += '  var fb = document.getElementById("itemFeedback");';
            html += '  var canvas = document.createElement("canvas");';
            html += '  canvas.width = img.width;';
            html += '  canvas.height = img.height;';
            html += '  var ctx = canvas.getContext("2d");';
            html += '  ctx.drawImage(img, 0, 0);';
            html += '  Quagga.decodeSingle({';
            html += '    src: canvas.toDataURL(),';
            html += '    numOfWorkers: 0,';
            html += '    decoder: { readers: ["code_128_reader", "ean_reader", "ean_8_reader", "code_39_reader", "upc_reader", "upc_e_reader"] },';
            html += '    locate: true';
            html += '  }, function(result) {';
            html += '    if (result && result.codeResult) {';
            html += '      var code = result.codeResult.code;';
            html += '      document.getElementById("itemInput").value = code;';
            html += '      fb.className = "feedback success";';
            html += '      fb.textContent = "Scanned: " + code;';
            html += '      handleItemScan(code);';
            html += '    } else {';
            html += '      fb.className = "feedback error";';
            html += '      fb.textContent = "No barcode found. Try a clearer image.";';
            html += '    }';
            html += '  });';
            html += '}';

            // Generic barcode scanning for qty, serial, bin
            html += 'function openBarcodeScannerFor(type) {';
            html += '  openLiveScanner(type);';
            html += '}';

            html += 'function processBarcodeFor(input, type) {';
            html += '  if (!input.files || !input.files[0]) return;';
            html += '  var file = input.files[0];';
            html += '  var fbId = type === "qty" ? "qtyFeedback" : (type === "serial" ? "serialFeedback" : "binFeedback");';
            html += '  var fb = document.getElementById(fbId);';
            html += '  fb.className = "feedback info";';
            html += '  fb.textContent = "Scanning barcode...";';
            html += '  var reader = new FileReader();';
            html += '  reader.onload = function(e) {';
            html += '    var img = new Image();';
            html += '    img.onload = function() {';
            html += '      scanBarcodeFor(img, type);';
            html += '    };';
            html += '    img.src = e.target.result;';
            html += '  };';
            html += '  reader.readAsDataURL(file);';
            html += '  input.value = "";';
            html += '}';

            html += 'function scanBarcodeFor(img, type) {';
            html += '  var inputId = type === "qty" ? "qtyInput" : (type === "serial" ? "serialInput" : "binInput");';
            html += '  var fbId = type === "qty" ? "qtyFeedback" : (type === "serial" ? "serialFeedback" : "binFeedback");';
            html += '  var fb = document.getElementById(fbId);';
            html += '  if (typeof BarcodeDetector !== "undefined") {';
            html += '    var detector = new BarcodeDetector({formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"]});';
            html += '    detector.detect(img).then(function(barcodes) {';
            html += '      if (barcodes.length > 0) {';
            html += '        var code = barcodes[0].rawValue;';
            html += '        document.getElementById(inputId).value = code;';
            html += '        fb.className = "feedback success";';
            html += '        fb.textContent = "Scanned: " + code;';
            html += '        handleScannedCode(code, type);';
            html += '      } else {';
            html += '        fb.className = "feedback error";';
            html += '        fb.textContent = "No barcode found. Try again.";';
            html += '      }';
            html += '    }).catch(function(err) {';
            html += '      console.error("Barcode error:", err);';
            html += '      fallbackBarcodeFor(img, type);';
            html += '    });';
            html += '  } else {';
            html += '    fallbackBarcodeFor(img, type);';
            html += '  }';
            html += '}';

            html += 'function fallbackBarcodeFor(img, type) {';
            html += '  var fbId = type === "qty" ? "qtyFeedback" : (type === "serial" ? "serialFeedback" : "binFeedback");';
            html += '  var fb = document.getElementById(fbId);';
            html += '  if (typeof Quagga === "undefined") {';
            html += '    var script = document.createElement("script");';
            html += '    script.src = "https://cdnjs.cloudflare.com/ajax/libs/quagga/0.12.1/quagga.min.js";';
            html += '    script.onload = function() { runQuaggaFor(img, type); };';
            html += '    script.onerror = function() {';
            html += '      fb.className = "feedback error";';
            html += '      fb.textContent = "Scanner not available. Please type manually.";';
            html += '    };';
            html += '    document.head.appendChild(script);';
            html += '  } else {';
            html += '    runQuaggaFor(img, type);';
            html += '  }';
            html += '}';

            html += 'function runQuaggaFor(img, type) {';
            html += '  var inputId = type === "qty" ? "qtyInput" : (type === "serial" ? "serialInput" : "binInput");';
            html += '  var fbId = type === "qty" ? "qtyFeedback" : (type === "serial" ? "serialFeedback" : "binFeedback");';
            html += '  var fb = document.getElementById(fbId);';
            html += '  var canvas = document.createElement("canvas");';
            html += '  canvas.width = img.width;';
            html += '  canvas.height = img.height;';
            html += '  var ctx = canvas.getContext("2d");';
            html += '  ctx.drawImage(img, 0, 0);';
            html += '  Quagga.decodeSingle({';
            html += '    src: canvas.toDataURL(),';
            html += '    numOfWorkers: 0,';
            html += '    decoder: { readers: ["code_128_reader", "ean_reader", "ean_8_reader", "code_39_reader", "upc_reader", "upc_e_reader"] },';
            html += '    locate: true';
            html += '  }, function(result) {';
            html += '    if (result && result.codeResult) {';
            html += '      var code = result.codeResult.code;';
            html += '      document.getElementById(inputId).value = code;';
            html += '      fb.className = "feedback success";';
            html += '      fb.textContent = "Scanned: " + code;';
            html += '      handleScannedCode(code, type);';
            html += '    } else {';
            html += '      fb.className = "feedback error";';
            html += '      fb.textContent = "No barcode found. Try a clearer image.";';
            html += '    }';
            html += '  });';
            html += '}';

            html += 'function handleScannedCode(code, type) {';
            html += '  if (type === "qty") {';
            html += '    var qty = parseInt(code);';
            html += '    if (!isNaN(qty) && qty > 0) {';
            html += '      handleQtyScan(code);';
            html += '    } else {';
            html += '      document.getElementById("qtyFeedback").className = "feedback error";';
            html += '      document.getElementById("qtyFeedback").textContent = "Invalid quantity: " + code;';
            html += '    }';
            html += '  } else if (type === "serial") {';
            html += '    handleSerialInput(code);';
            html += '  } else if (type === "bin") {';
            html += '    handleBinScan(code);';
            html += '  }';
            html += '}';

            // Live camera scanner functions
            html += 'var cameraStream = null;';
            html += 'var scannerActive = false;';
            html += 'var currentScanType = "item";';

            html += 'function openLiveScanner(type) {';
            html += '  currentScanType = type || "item";';
            html += '  document.getElementById("cameraModal").style.display = "flex";';
            html += '  startCameraStream();';
            html += '}';

            html += 'function closeCameraScanner() {';
            html += '  document.getElementById("cameraModal").style.display = "none";';
            html += '  stopCameraStream();';
            html += '}';

            html += 'function startCameraStream() {';
            html += '  var video = document.getElementById("cameraVideo");';
            html += '  var fb = document.getElementById("cameraFeedback");';
            html += '  fb.textContent = "Starting camera...";';
            html += '  fb.className = "camera-feedback";';
            html += '  navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } })';
            html += '    .then(function(stream) {';
            html += '      cameraStream = stream;';
            html += '      video.srcObject = stream;';
            html += '      video.play();';
            html += '      fb.textContent = "Point camera at barcode...";';
            html += '      scannerActive = true;';
            html += '      requestAnimationFrame(scanVideoFrame);';
            html += '    })';
            html += '    .catch(function(err) {';
            html += '      console.error("Camera error:", err);';
            html += '      fb.textContent = "Camera access denied. Use gallery instead.";';
            html += '      fb.className = "camera-feedback error";';
            html += '    });';
            html += '}';

            html += 'function stopCameraStream() {';
            html += '  scannerActive = false;';
            html += '  if (cameraStream) {';
            html += '    cameraStream.getTracks().forEach(function(track) { track.stop(); });';
            html += '    cameraStream = null;';
            html += '  }';
            html += '  var video = document.getElementById("cameraVideo");';
            html += '  if (video) video.srcObject = null;';
            html += '}';

            html += 'function scanVideoFrame() {';
            html += '  if (!scannerActive) return;';
            html += '  var video = document.getElementById("cameraVideo");';
            html += '  if (video.readyState !== video.HAVE_ENOUGH_DATA) {';
            html += '    requestAnimationFrame(scanVideoFrame);';
            html += '    return;';
            html += '  }';
            html += '  if (typeof BarcodeDetector !== "undefined") {';
            html += '    var detector = new BarcodeDetector({formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"]});';
            html += '    detector.detect(video).then(function(barcodes) {';
            html += '      if (barcodes.length > 0 && scannerActive) {';
            html += '        var code = barcodes[0].rawValue;';
            html += '        onBarcodeDetected(code);';
            html += '      } else if (scannerActive) {';
            html += '        requestAnimationFrame(scanVideoFrame);';
            html += '      }';
            html += '    }).catch(function() {';
            html += '      if (scannerActive) requestAnimationFrame(scanVideoFrame);';
            html += '    });';
            html += '  } else {';
            html += '    scanWithQuaggaLive(video);';
            html += '  }';
            html += '}';

            html += 'function scanWithQuaggaLive(video) {';
            html += '  if (typeof Quagga === "undefined") {';
            html += '    var script = document.createElement("script");';
            html += '    script.src = "https://cdnjs.cloudflare.com/ajax/libs/quagga/0.12.1/quagga.min.js";';
            html += '    script.onload = function() { doQuaggaLiveScan(video); };';
            html += '    document.head.appendChild(script);';
            html += '  } else {';
            html += '    doQuaggaLiveScan(video);';
            html += '  }';
            html += '}';

            html += 'function doQuaggaLiveScan(video) {';
            html += '  var canvas = document.createElement("canvas");';
            html += '  canvas.width = video.videoWidth || 640;';
            html += '  canvas.height = video.videoHeight || 480;';
            html += '  var ctx = canvas.getContext("2d");';
            html += '  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);';
            html += '  Quagga.decodeSingle({';
            html += '    src: canvas.toDataURL(),';
            html += '    numOfWorkers: 0,';
            html += '    decoder: { readers: ["code_128_reader", "ean_reader", "code_39_reader", "upc_reader"] },';
            html += '    locate: true';
            html += '  }, function(result) {';
            html += '    if (result && result.codeResult && scannerActive) {';
            html += '      onBarcodeDetected(result.codeResult.code);';
            html += '    } else if (scannerActive) {';
            html += '      setTimeout(function() { requestAnimationFrame(scanVideoFrame); }, 200);';
            html += '    }';
            html += '  });';
            html += '}';

            html += 'function onBarcodeDetected(code) {';
            html += '  scannerActive = false;';
            html += '  var fb = document.getElementById("cameraFeedback");';
            html += '  fb.textContent = "Found: " + code;';
            html += '  fb.className = "camera-feedback success";';
            html += '  setTimeout(function() {';
            html += '    closeCameraScanner();';
            html += '    applyScannedCode(code, currentScanType);';
            html += '  }, 500);';
            html += '}';

            html += 'function applyScannedCode(code, type) {';
            html += '  if (type === "item") {';
            html += '    document.getElementById("itemInput").value = code;';
            html += '    document.getElementById("itemFeedback").className = "feedback success";';
            html += '    document.getElementById("itemFeedback").textContent = "Scanned: " + code;';
            html += '    handleItemScan(code);';
            html += '  } else {';
            html += '    handleScannedCode(code, type);';
            html += '  }';
            html += '}';

            html += 'function switchToGallery() {';
            html += '  closeCameraScanner();';
            html += '  if (currentScanType === "item") {';
            html += '    document.getElementById("barcodeImageInput").click();';
            html += '  } else {';
            html += '    var inputId = currentScanType === "qty" ? "barcodeQtyInput" : (currentScanType === "serial" ? "barcodeSerialInput" : "barcodeBinInput");';
            html += '    document.getElementById(inputId).click();';
            html += '  }';
            html += '}';

            html += 'function switchToCamera() {';
            html += '  startCameraStream();';
            html += '}';

            html += '</script>';

            // ==================== CSS ====================
            html += '<style>';
            html += '.top-bar { display: flex; justify-content: space-between; align-items: center; padding: 10px 15px; background: #f7fafc; margin-bottom: 10px; }';
            html += '.po-info { display: flex; flex-direction: column; }';
            html += '.po-num { font-weight: 700; color: #2d3748; font-size: 16px; }';
            html += '.po-vendor { color: #718096; font-size: 14px; }';
            html += '.btn-summary { background: #4299e1; color: white; border: none; padding: 10px 15px; border-radius: 8px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 8px; }';
            html += '.badge { background: white; color: #4299e1; padding: 2px 8px; border-radius: 10px; font-size: 14px; }';
            html += '.scan-page { background: white; border-radius: 12px; margin: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); overflow: hidden; }';
            html += '.scan-header { background: linear-gradient(135deg, #1a365d 0%, #2d4a7c 100%); color: white; padding: 18px 20px; font-size: 18px; font-weight: 700; text-align: center; }';
            html += '.scan-body { padding: 20px; }';
            html += '.item-card { background: #ebf8ff; padding: 15px; border-radius: 10px; margin-bottom: 15px; }';
            html += '.item-name { font-weight: 700; font-size: 16px; color: #2d3748; margin-bottom: 5px; }';
            html += '.item-qty, .item-lot { font-size: 14px; color: #4a5568; }';
            html += '.tag { display: inline-block; padding: 3px 8px; border-radius: 4px; font-size: 11px; font-weight: 600; margin-left: 5px; }';
            html += '.tag.serial { background: #e9d8fd; color: #6b46c1; }';
            html += '.tag.lot { background: #feebc8; color: #c05621; }';
            html += '.tag.bin { background: #bee3f8; color: #2b6cb0; }';
            html += '.qty-info { display: flex; gap: 10px; margin-bottom: 15px; }';
            html += '.qty-stat { flex: 1; background: #f7fafc; padding: 12px; border-radius: 8px; text-align: center; }';
            html += '.qty-stat.remaining { background: #c6f6d5; }';
            html += '.qty-stat .label { display: block; font-size: 12px; color: #718096; }';
            html += '.qty-stat .value { font-size: 28px; font-weight: 700; color: #2d3748; }';
            html += '.input-with-camera { display: flex; gap: 10px; align-items: stretch; }';
            html += '.input-with-camera .main-input { flex: 1; }';
            html += '.camera-btn { width: 70px; background: linear-gradient(135deg, #4299e1 0%, #3182ce 100%); color: white; border: none; border-radius: 12px; font-size: 28px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; }';
            html += '.camera-btn:active { transform: scale(0.95); background: linear-gradient(135deg, #3182ce 0%, #2c5282 100%); }';
            html += '.main-input { width: 100%; padding: 20px; font-size: 22px; border: 3px solid #e2e8f0; border-radius: 12px; text-align: center; font-family: monospace; text-transform: uppercase; box-sizing: border-box; }';
            html += '.main-input:focus { outline: none; border-color: #4299e1; box-shadow: 0 0 0 4px rgba(66,153,225,0.2); }';
            html += '.feedback { padding: 10px; border-radius: 8px; text-align: center; margin-top: 10px; min-height: 20px; }';
            html += '.feedback.info { background: #bee3f8; color: #2b6cb0; }';
            html += '.feedback.success { background: #c6f6d5; color: #276749; }';
            html += '.feedback.error { background: #fed7d7; color: #c53030; }';
            html += '.progress-bar { background: #e2e8f0; height: 30px; border-radius: 15px; margin-bottom: 15px; position: relative; overflow: hidden; }';
            html += '.progress-fill { background: linear-gradient(90deg, #48bb78, #38a169); height: 100%; transition: width 0.3s; }';
            html += '.progress-text { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); font-weight: 700; color: #2d3748; }';
            html += '.scanned-list { max-height: 150px; overflow-y: auto; margin: 15px 0; }';
            html += '.serial-row { display: flex; justify-content: space-between; background: #f7fafc; padding: 10px 15px; border-radius: 6px; margin-bottom: 5px; }';
            html += '.serial-row .sn { font-family: monospace; font-weight: 600; }';
            html += '.serial-row .bin { color: #4299e1; font-weight: 500; }';
            html += '.action-buttons { display: flex; gap: 10px; margin-top: 15px; }';
            html += '.btn-back { flex: 1; padding: 14px; background: #e2e8f0; color: #4a5568; border: none; border-radius: 8px; font-size: 16px; font-weight: 600; cursor: pointer; }';
            html += '.btn-clear { flex: 1; padding: 14px; background: #fed7d7; color: #c53030; border: none; border-radius: 8px; font-size: 16px; font-weight: 600; cursor: pointer; margin-top: 15px; }';
            html += '.bin-select-section { margin-top: 20px; padding-top: 15px; border-top: 1px solid #e2e8f0; }';
            html += '.bin-select-header { font-size: 14px; color: #718096; margin-bottom: 12px; }';
            html += '.bin-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; max-height: 200px; overflow-y: auto; padding: 5px; }';
            html += '.bin-btn { background: white; border: 2px solid #4299e1; padding: 15px 10px; border-radius: 8px; text-align: center; cursor: pointer; font-family: monospace; font-weight: 700; font-size: 14px; color: #2b6cb0; transition: all 0.15s; }';
            html += '.bin-btn:active { background: #4299e1; color: white; transform: scale(0.98); }';
            // Summary overlay
            html += '.summary-overlay { display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); z-index: 1000; align-items: flex-end; justify-content: center; }';
            html += '.summary-panel { background: white; width: 100%; max-height: 80vh; border-radius: 20px 20px 0 0; display: flex; flex-direction: column; }';
            html += '.summary-header { display: flex; justify-content: space-between; align-items: center; padding: 15px 20px; border-bottom: 1px solid #e2e8f0; font-size: 18px; font-weight: 700; }';
            html += '.close-btn { background: none; border: none; font-size: 28px; cursor: pointer; color: #718096; }';
            html += '.summary-body { flex: 1; overflow-y: auto; padding: 15px; }';
            html += '.sum-item { background: #f7fafc; border-radius: 10px; margin-bottom: 10px; overflow: hidden; }';
            html += '.sum-header { display: flex; align-items: center; padding: 15px; cursor: pointer; gap: 10px; }';
            html += '.sum-header:active { background: #e2e8f0; }';
            html += '.sum-expand { width: 24px; height: 24px; background: #4299e1; color: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 16px; flex-shrink: 0; }';
            html += '.sum-name { font-weight: 600; font-size: 14px; flex: 1; }';
            html += '.sum-qty { background: #4299e1; color: white; padding: 4px 12px; border-radius: 20px; font-weight: 600; font-size: 13px; }';
            html += '.sum-details { padding: 0 15px 15px 15px; border-top: 1px solid #e2e8f0; }';
            html += '.detail-section { padding: 12px 0; border-bottom: 1px solid #e2e8f0; }';
            html += '.detail-section:last-of-type { border-bottom: none; }';
            html += '.detail-label { font-size: 11px; color: #718096; text-transform: uppercase; font-weight: 600; margin-bottom: 6px; }';
            html += '.detail-value { font-size: 14px; color: #2d3748; font-weight: 500; }';
            html += '.serial-detail-list, .bin-detail-list { display: flex; flex-direction: column; gap: 6px; }';
            html += '.serial-detail-row, .bin-detail-row { display: flex; justify-content: space-between; align-items: center; background: white; padding: 8px 12px; border-radius: 6px; }';
            html += '.sn-text { font-family: monospace; font-weight: 600; color: #2d3748; }';
            html += '.bin-text { color: #4299e1; font-weight: 500; font-size: 13px; }';
            html += '.bin-name { font-family: monospace; font-weight: 600; color: #2b6cb0; }';
            html += '.bin-qty { background: #bee3f8; color: #2b6cb0; padding: 2px 8px; border-radius: 10px; font-size: 12px; font-weight: 600; }';
            html += '.sum-actions { padding: 10px 0 0 0; margin-top: 10px; border-top: 1px solid #e2e8f0; }';
            html += '.sum-actions button { width: 100%; background: #fed7d7; color: #c53030; border: none; padding: 10px 15px; border-radius: 6px; cursor: pointer; font-weight: 600; }';
            html += '.empty { text-align: center; color: #a0aec0; padding: 40px; }';
            html += '.summary-footer { padding: 15px; border-top: 1px solid #e2e8f0; display: flex; gap: 10px; }';
            html += '.btn-scan-more { flex: 1; padding: 16px; background: #e2e8f0; color: #4a5568; border: none; border-radius: 10px; font-size: 16px; font-weight: 600; cursor: pointer; }';
            html += '.btn-create-ir { flex: 2; padding: 16px; background: #48bb78; color: white; border: none; border-radius: 10px; font-size: 16px; font-weight: 600; cursor: pointer; }';
            html += '.btn-create-ir:disabled { background: #cbd5e0; }';
            // Toast
            html += '.success-toast { display: none; position: fixed; bottom: 100px; left: 50%; transform: translateX(-50%); background: #48bb78; color: white; padding: 15px 25px; border-radius: 30px; align-items: center; gap: 10px; font-weight: 600; box-shadow: 0 4px 15px rgba(0,0,0,0.2); z-index: 1001; }';
            html += '.toast-icon { font-size: 20px; }';
            // Item list styles
            html += '.item-list-header { font-size: 14px; color: #718096; margin: 20px 0 10px 0; padding-top: 15px; border-top: 1px solid #e2e8f0; }';
            html += '.item-list { max-height: 300px; overflow-y: auto; }';
            html += '.item-row { display: flex; flex-direction: column; padding: 12px 15px; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 8px; cursor: pointer; transition: all 0.2s; }';
            html += '.item-row:active { background: #ebf8ff; border-color: #4299e1; }';
            html += '.item-row.fully-scanned { opacity: 0.5; background: #f0f0f0; }';
            html += '.item-row-main { display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px; }';
            html += '.item-row-name { font-weight: 600; color: #2d3748; font-size: 14px; flex: 1; }';
            html += '.item-row-qty { background: #4299e1; color: white; padding: 4px 10px; border-radius: 15px; font-weight: 600; font-size: 13px; }';
            html += '.item-row-tags { display: flex; gap: 5px; flex-wrap: wrap; }';
            html += '.item-row-tags .tag { margin-left: 0; font-size: 10px; }';
            html += '.scanned-tag { background: #48bb78; color: white; padding: 3px 8px; border-radius: 4px; font-size: 10px; font-weight: 600; }';
            // Camera modal styles
            html += '.camera-modal { display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.9); z-index: 2000; align-items: center; justify-content: center; }';
            html += '.camera-modal-content { background: #1a1a1a; width: 100%; max-width: 500px; border-radius: 16px; overflow: hidden; margin: 20px; }';
            html += '.camera-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; background: #2d2d2d; }';
            html += '.camera-title { color: white; font-size: 18px; font-weight: 700; }';
            html += '.camera-close { background: none; border: none; color: white; font-size: 32px; cursor: pointer; line-height: 1; }';
            html += '.camera-body { position: relative; background: #000; }';
            html += '.camera-body video { width: 100%; display: block; }';
            html += '.camera-overlay { position: absolute; top: 0; left: 0; right: 0; bottom: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }';
            html += '.scan-region { width: 70%; height: 40%; border: 3px solid #4299e1; border-radius: 12px; box-shadow: 0 0 0 9999px rgba(0,0,0,0.5); }';
            html += '.camera-feedback { padding: 16px; text-align: center; color: white; font-size: 16px; background: #2d2d2d; }';
            html += '.camera-feedback.success { background: #059669; }';
            html += '.camera-feedback.error { background: #dc2626; }';
            html += '.camera-footer { display: flex; gap: 10px; padding: 16px; background: #2d2d2d; }';
            html += '.camera-btn-option { flex: 1; padding: 14px; border: none; border-radius: 8px; font-size: 15px; font-weight: 600; cursor: pointer; background: #404040; color: white; }';
            html += '.camera-btn-option.active { background: #4299e1; }';
            html += '</style>';

            html += getFooter();
            response.write(html);
        }
        function saveDraft(request, response) {
            try {
                var body = request.body;
                var data = JSON.parse(body);
                var poId = data.po_id;
                delete data.po_id;

                saveDraftData(poId, data);

                response.setHeader({name: 'Content-Type', value: 'application/json'});
                response.write(JSON.stringify({success: true}));
            } catch(e) {
                response.setHeader({name: 'Content-Type', value: 'application/json'});
                response.write(JSON.stringify({success: false, error: e.message}));
            }
        }

        function searchPO(response, params) {
            var searchQuery = params.q || '';
            var locationSession = getSession('receiving_location');

            if (!searchQuery || !locationSession) {
                response.write('<script>window.location.href="' + getSuiteletUrl('receiving_list') + '";</script>');
                return;
            }

            // Try exact match
            try {
                var exactSearch = search.create({
                    type: search.Type.PURCHASE_ORDER,
                    filters: [
                        ['tranid', 'is', searchQuery],
                        'AND',
                        ['location', 'anyof', locationSession.id]
                    ],
                    columns: ['internalid']
                });
                var exactResults = exactSearch.run().getRange({start: 0, end: 1});

                if (exactResults.length > 0) {
                    response.write('<script>window.location.href="' + getSuiteletUrl('receive_po', {po_id: exactResults[0].id}) + '";</script>');
                    return;
                }
            } catch(e) {}

            response.write('<script>window.location.href="' + getSuiteletUrl('receiving_list', {q: searchQuery}) + '";</script>');
        }

        function processReceiving(request, response) {
            var params = request.parameters;
            var poId = params.po_id;
            var locationSession = getSession('receiving_location');

            // Build a mapping from item ID to form line indices (array to handle duplicate items)
            // This is needed because PO form uses PO line indices, but IR has different indices
            var lineCount = parseInt(params.line_count) || 100;
            var itemToFormLines = {};
            for (var f = 0; f < lineCount; f++) {
                var formItemId = params['item_' + f];
                if (formItemId) {
                    if (!itemToFormLines[formItemId]) {
                        itemToFormLines[formItemId] = [];
                    }
                    itemToFormLines[formItemId].push(f);
                }
            }
            log.debug('Item to form lines mapping', JSON.stringify(itemToFormLines));

            var irRecord = record.transform({
                fromType: record.Type.PURCHASE_ORDER,
                fromId: poId,
                toType: record.Type.ITEM_RECEIPT,
                isDynamic: true
            });

            var receivedItems = [];
            var irLineCount = irRecord.getLineCount({sublistId: 'item'});

            for (var i = 0; i < irLineCount; i++) {
                // Get the item ID from IR line to find corresponding form params
                var irItemId = irRecord.getSublistValue({sublistId: 'item', fieldId: 'item', line: i});
                var formLineIndices = itemToFormLines[irItemId];

                // If we can't find a matching form line, mark as not receiving and continue
                if (!formLineIndices || formLineIndices.length === 0) {
                    log.debug('No form line found for IR item - setting itemreceive to false', {irLine: i, itemId: irItemId});
                    irRecord.selectLine({sublistId: 'item', line: i});
                    irRecord.setCurrentSublistValue({sublistId: 'item', fieldId: 'itemreceive', value: false});
                    irRecord.commitLine({sublistId: 'item'});
                    continue;
                }

                // Take the first form line index (shift to handle duplicate items in order)
                var formLineIndex = formLineIndices.shift();

                // Use form line index to get params
                var isSelected = params['selected_' + formLineIndex] === 'on' || params['selected_' + formLineIndex] === 'true';
                var receiveQty = parseFloat(params['qty_' + formLineIndex]) || 0;
                var itemType = params['itemtype_' + formLineIndex] || 'inventory';
                var usesBins = params['usebins_' + formLineIndex] === 'true';
                var lotNumber = params['lot_' + formLineIndex] || '';

                // Parse serial bins data (for serialized items)
                var serialBins = [];
                try {
                    if (params['serialbins_' + formLineIndex]) {
                        serialBins = JSON.parse(params['serialbins_' + formLineIndex]);
                    }
                } catch(e) { serialBins = []; }

                // Parse bin allocations data (for lot/inventory items)
                var binAllocations = [];
                try {
                    if (params['binallocations_' + formLineIndex]) {
                        binAllocations = JSON.parse(params['binallocations_' + formLineIndex]);
                    }
                } catch(e) { binAllocations = []; }

                irRecord.selectLine({sublistId: 'item', line: i});

                if (isSelected && receiveQty > 0) {
                    irRecord.setCurrentSublistValue({sublistId: 'item', fieldId: 'itemreceive', value: true});
                    irRecord.setCurrentSublistValue({sublistId: 'item', fieldId: 'quantity', value: receiveQty});

                    // Set location if available
                    if (locationSession && locationSession.id) {
                        try {
                            irRecord.setCurrentSublistValue({sublistId: 'item', fieldId: 'location', value: locationSession.id});
                        } catch(e) {
                            log.debug('Could not set location', e);
                        }
                    }

                    // Get primary bin for QC record (first bin used)
                    var primaryBinId = '';

                    // Handle inventory detail for serialized items with per-serial bins
                    if (itemType === 'serial' && serialBins.length > 0) {
                        try {
                            var invDetail = irRecord.getCurrentSublistSubrecord({
                                sublistId: 'item',
                                fieldId: 'inventorydetail'
                            });
                            // Clear existing lines
                            var existingLines = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                            for (var x = existingLines - 1; x >= 0; x--) {
                                invDetail.removeLine({sublistId: 'inventoryassignment', line: x});
                            }
                            // Add serial numbers with their respective bins
                            for (var s = 0; s < serialBins.length; s++) {
                                var serialEntry = serialBins[s];
                                invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'receiptinventorynumber', value: serialEntry.serial});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: 1});
                                if (serialEntry.binId) {
                                    invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: serialEntry.binId});
                                    if (!primaryBinId) primaryBinId = serialEntry.binId;
                                }
                                invDetail.commitLine({sublistId: 'inventoryassignment'});
                            }
                        } catch(e) {
                            log.error('Error setting serial numbers with bins', e);
                        }
                    }
                    // Handle lot items with multi-bin allocations
                    else if (itemType === 'lot' && lotNumber) {
                        try {
                            var invDetail = irRecord.getCurrentSublistSubrecord({
                                sublistId: 'item',
                                fieldId: 'inventorydetail'
                            });
                            // Clear existing lines
                            var existingLines = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                            for (var x = existingLines - 1; x >= 0; x--) {
                                invDetail.removeLine({sublistId: 'inventoryassignment', line: x});
                            }
                            // Add lot with bin allocations
                            if (usesBins && binAllocations.length > 0) {
                                for (var ba = 0; ba < binAllocations.length; ba++) {
                                    var alloc = binAllocations[ba];
                                    if (alloc.qty > 0) {
                                        invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'receiptinventorynumber', value: lotNumber.trim()});
                                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: alloc.qty});
                                        if (alloc.binId) {
                                            invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: alloc.binId});
                                            if (!primaryBinId) primaryBinId = alloc.binId;
                                        }
                                        invDetail.commitLine({sublistId: 'inventoryassignment'});
                                    }
                                }
                            } else {
                                // No bins, just lot number
                                invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'receiptinventorynumber', value: lotNumber.trim()});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: receiveQty});
                                invDetail.commitLine({sublistId: 'inventoryassignment'});
                            }
                        } catch(e) {
                            log.error('Error setting lot number with bins', e);
                        }
                    }
                    // Handle regular inventory with multi-bin allocations
                    else if (usesBins && binAllocations.length > 0) {
                        try {
                            var invDetail = irRecord.getCurrentSublistSubrecord({
                                sublistId: 'item',
                                fieldId: 'inventorydetail'
                            });
                            // Clear existing lines
                            var existingLines = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                            for (var x = existingLines - 1; x >= 0; x--) {
                                invDetail.removeLine({sublistId: 'inventoryassignment', line: x});
                            }
                            // Add bin allocations
                            for (var ba = 0; ba < binAllocations.length; ba++) {
                                var alloc = binAllocations[ba];
                                if (alloc.qty > 0 && alloc.binId) {
                                    invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                    invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: alloc.qty});
                                    invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: alloc.binId});
                                    if (!primaryBinId) primaryBinId = alloc.binId;
                                    invDetail.commitLine({sublistId: 'inventoryassignment'});
                                }
                            }
                        } catch(e) {
                            log.error('Error setting bin allocations', e);
                        }
                    }

                    receivedItems.push({
                        item: irRecord.getCurrentSublistValue({sublistId: 'item', fieldId: 'item'}),
                        itemText: irRecord.getCurrentSublistText({sublistId: 'item', fieldId: 'item'}),
                        quantity: receiveQty,
                        lineNum: i + 1,
                        binId: primaryBinId,
                        serialBins: serialBins,
                        binAllocations: binAllocations,
                        lotNumber: lotNumber,
                        itemType: itemType
                    });
                } else {
                    irRecord.setCurrentSublistValue({sublistId: 'item', fieldId: 'itemreceive', value: false});
                }
                irRecord.commitLine({sublistId: 'item'});
            }

            var irId = irRecord.save({ignoreMandatoryFields: true});

            // Clear draft data after successful receipt
            clearDraftData(poId);

            // Create QC Header and Lines
            var qcHeaderId = createQCHeader(irId, poId, receivedItems);

            // Update IR with QC Header reference
            try {
                record.submitFields({
                    type: record.Type.ITEM_RECEIPT,
                    id: irId,
                    values: {'custbody_qc_header_ref': qcHeaderId}
                });
            } catch(e) {
                log.error('Error setting QC reference on IR', e);
            }

            response.write('<script>window.location.href="' + getSuiteletUrl('ir_details', {ir_id: irId, qc_id: qcHeaderId}) + '";</script>');
        }

        function createQCHeader(irId, poId, receivedItems) {
            var vendorId = null;
            try {
                var poRec = record.load({type: record.Type.PURCHASE_ORDER, id: poId, isDynamic: false});
                vendorId = poRec.getValue('entity');
            } catch(e) {}

            var qcHeader = record.create({type: 'customrecord_qc_header', isDynamic: true});
            qcHeader.setValue({fieldId: 'custrecord_qch_item_receipt', value: irId});
            if (poId) qcHeader.setValue({fieldId: 'custrecord_qch_po', value: poId});
            if (vendorId) qcHeader.setValue({fieldId: 'custrecord_qch_vendor', value: vendorId});
            qcHeader.setValue({fieldId: 'custrecord_qch_status', value: '1'});
            qcHeader.setValue({fieldId: 'custrecord_qch_total_lines', value: receivedItems.length});
            qcHeader.setValue({fieldId: 'custrecord_qch_current_line', value: 0});

            var qcHeaderId = qcHeader.save({ignoreMandatoryFields: true});

            for (var i = 0; i < receivedItems.length; i++) {
                var qcLine = record.create({type: 'customrecord_qc_line', isDynamic: true});
                qcLine.setValue({fieldId: 'custrecord_qcl_parent', value: qcHeaderId});
                qcLine.setValue({fieldId: 'custrecord_qcl_line_number', value: i + 1});
                qcLine.setValue({fieldId: 'custrecord_qcl_item', value: receivedItems[i].item});
                qcLine.setValue({fieldId: 'custrecord_qcl_item_description', value: receivedItems[i].itemText});
                qcLine.setValue({fieldId: 'custrecord_qcl_quantity', value: receivedItems[i].quantity});
                qcLine.setValue({fieldId: 'custrecord_qcl_line_result', value: '3'});
                // Set is_serial flag for serialized items
                if (receivedItems[i].itemType === 'serial') {
                    qcLine.setValue({fieldId: 'custrecord_is_serial', value: true});
                }
                qcLine.save({ignoreMandatoryFields: true});
            }

            return qcHeaderId;
        }

        function renderItemReceiptDetails(response, irId, qcId) {
            var irRecord = record.load({type: record.Type.ITEM_RECEIPT, id: irId});

            var html = getHeader('Receipt Created', null, true);

            html += '<div class="success-page">';
            html += '<div class="success-icon">✓</div>';
            html += '<h1>Item Receipt Created</h1>';
            html += '<div class="success-details">';
            var irUrl = url.resolveRecord({recordType: 'itemreceipt', recordId: irId, isEditMode: false});
            html += '<div class="success-number"><a href="' + irUrl + '" target="_blank" style="color:#1a365d;text-decoration:underline;">' + irRecord.getValue('tranid') + '</a></div>';
            html += '<div class="success-info">';
            html += '<p><strong>PO Reference:</strong> ' + irRecord.getText('createdfrom') + '</p>';
            html += '<p><strong>Date:</strong> ' + irRecord.getValue('trandate') + '</p>';
            html += '</div>';
            html += '</div>';

            html += '<div class="next-actions">';
            html += '<p class="next-label">What would you like to do next?</p>';
            if (qcId) {
                html += '<a href="' + getSuiteletUrl('qc_start', {qc_id: qcId}) + '" class="btn btn-warning btn-block btn-lg">Start Quality Check</a>';
            }
            html += '<a href="' + getSuiteletUrl('receiving_list') + '" class="btn btn-primary btn-block">Receive Another PO</a>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-secondary btn-block">Back to Home</a>';
            html += '</div>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== QUALITY CHECK MODULE ====================
        function renderQualityList(response, params) {
            var tab = params.tab || 'pending';

            var html = getHeader('Quality Analysis', null, true);

            // Tabs
            html += '<div class="tabs-container">';
            html += '<a href="' + getSuiteletUrl('quality', {tab: 'pending'}) + '" class="tab ' + (tab === 'pending' ? 'active' : '') + '">Pending</a>';
            html += '<a href="' + getSuiteletUrl('quality', {tab: 'inprogress'}) + '" class="tab ' + (tab === 'inprogress' ? 'active' : '') + '">In Progress</a>';
            html += '<a href="' + getSuiteletUrl('quality', {tab: 'completed'}) + '" class="tab ' + (tab === 'completed' ? 'active' : '') + '">Completed</a>';
            html += '</div>';

            var statusMap = {pending: '1', inprogress: '2', completed: '3'};
            var status = statusMap[tab] || '1';

            html += '<div class="qc-list">';
            html += renderQCListContent(status, tab);
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function renderQCListContent(status, type) {
            var html = '';

            try {
                var qcSearch = search.create({
                    type: 'customrecord_qc_header',
                    filters: [['custrecord_qch_status', 'anyof', status]],
                    columns: [
                        search.createColumn({name: 'internalid', sort: search.Sort.DESC}),
                        'custrecord_qch_item_receipt',
                        'custrecord_qch_vendor',
                        'custrecord_qch_po',
                        'custrecord_qch_total_lines',
                        'custrecord_qch_current_line',
                        'custrecord_qch_overall_result',
                        'created'
                    ]
                });

                var results = qcSearch.run().getRange({start: 0, end: 50});

                if (results.length === 0) {
                    html += '<div class="empty-state">';
                    html += '<div class="empty-icon">✅</div>';
                    html += '<div class="empty-text">No ' + type + ' quality checks</div>';
                    html += '</div>';
                } else {
                    results.forEach(function(r) {
                        var totalLines = parseInt(r.getValue('custrecord_qch_total_lines')) || 0;
                        var currentLine = parseInt(r.getValue('custrecord_qch_current_line')) || 0;
                        var progress = totalLines > 0 ? Math.round((currentLine / totalLines) * 100) : 0;
                        var result = r.getText('custrecord_qch_overall_result');

                        var actionUrl, actionText, actionClass;
                        if (type === 'pending') {
                            actionUrl = getSuiteletUrl('qc_start', {qc_id: r.id});
                            actionText = 'Start';
                            actionClass = 'warning';
                        } else if (type === 'inprogress') {
                            // If all lines done, go to summary; otherwise go to next line
                            if (currentLine >= totalLines) {
                                actionUrl = getSuiteletUrl('qc_summary', {qc_id: r.id});
                                actionText = 'Review';
                            } else {
                                actionUrl = getSuiteletUrl('qc_line', {qc_id: r.id, line: currentLine + 1});
                                actionText = 'Continue';
                            }
                            actionClass = 'primary';
                        } else {
                            actionUrl = getSuiteletUrl('qc_view', {qc_id: r.id});
                            actionText = 'View';
                            actionClass = 'secondary';
                        }

                        html += '<div class="qc-card">';
                        html += '<div class="qc-card-main">';
                        html += '<div class="qc-number">QC-' + r.id + '</div>';
                        html += '<div class="qc-po">' + (r.getText('custrecord_qch_po') || '-') + '</div>';
                        html += '<div class="qc-ir">' + (r.getText('custrecord_qch_item_receipt') || '-') + '</div>';
                        html += '<div class="qc-vendor">' + (r.getText('custrecord_qch_vendor') || '-') + '</div>';
                        if (type !== 'pending') {
                            html += '<div class="qc-progress">';
                            html += '<div class="progress-bar"><div class="progress-fill" style="width:' + progress + '%"></div></div>';
                            html += '<span class="progress-text">' + currentLine + '/' + totalLines + '</span>';
                            html += '</div>';
                        }
                        if (type === 'completed' && result) {
                            var badgeClass = result === 'Pass' ? 'success' : (result === 'Fail' ? 'danger' : 'warning');
                            html += '<div class="qc-result ' + badgeClass + '">' + result + '</div>';
                        }
                        html += '</div>';
                        html += '<a href="' + actionUrl + '" class="qc-action btn btn-' + actionClass + '">' + actionText + '</a>';
                        html += '</div>';
                    });
                }
            } catch(e) {
                // QC custom record may not exist yet
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">⚙️</div>';
                html += '<div class="empty-text">Quality Check module not configured</div>';
                html += '<p style="color:#6b7280;font-size:14px;margin-top:8px">Please create the QC Header custom record first</p>';
                html += '</div>';
            }

            return html;
        }

        function startQualityCheck(response, qcId) {
            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
            var totalLines = parseInt(qcHeader.getValue('custrecord_qch_total_lines'));

            var html = getHeader('Start QC Inspection', null, true);

            html += '<div class="page-title">';
            html += '<h1>🔍 Quality Check</h1>';
            html += '<p>QC-' + qcId + ' • ' + totalLines + ' line(s) to inspect</p>';
            html += '</div>';

            html += '<div class="qc-start-options">';
            html += '<p style="color:#6b7280;margin-bottom:20px;">How would you like to proceed?</p>';

            // Option 1: Quick Pass All
            html += '<a href="' + getSuiteletUrl('qc_quick_pass', {qc_id: qcId}) + '" class="start-option quick-pass" onclick="return confirm(\'Mark all ' + totalLines + ' line(s) as PASS?\\n\\nAll checks (Visual, Packaging, Label, Quantity) will be set to Pass.\');">';
            html += '<div class="option-icon">✓</div>';
            html += '<div class="option-content">';
            html += '<div class="option-title">Quick Pass All</div>';
            html += '<div class="option-desc">Mark all lines as Pass with one click</div>';
            html += '</div>';
            html += '</a>';

            // Option 2: Detailed Review
            html += '<form method="POST" action="' + getSuiteletUrl('qc_start_detailed') + '" style="margin:0;">';
            html += '<input type="hidden" name="qc_id" value="' + qcId + '">';
            html += '<button type="submit" class="start-option detailed-review">';
            html += '<div class="option-icon">📋</div>';
            html += '<div class="option-content">';
            html += '<div class="option-title">Detailed Review</div>';
            html += '<div class="option-desc">Inspect each line individually</div>';
            html += '</div>';
            html += '</button>';
            html += '</form>';

            html += '</div>';

            html += '<a href="' + getSuiteletUrl('quality') + '" class="btn btn-secondary btn-block" style="margin-top:20px;">← Back to QC List</a>';

            // Styles for options
            html += '<style>';
            html += '.qc-start-options { padding: 0 16px; }';
            html += '.start-option { display: flex; align-items: center; background: white; border-radius: 12px; padding: 20px; margin-bottom: 12px; text-decoration: none; color: inherit; border: 2px solid #e5e7eb; transition: all 0.2s; width: 100%; text-align: left; cursor: pointer; }';
            html += '.start-option:hover { border-color: #1a365d; transform: translateY(-2px); box-shadow: 0 4px 12px rgba(0,0,0,0.1); }';
            html += '.start-option.quick-pass { border-color: #22c55e; background: linear-gradient(135deg, #f0fdf4, #dcfce7); }';
            html += '.start-option.quick-pass:hover { border-color: #16a34a; }';
            html += '.start-option.detailed-review { border-color: #3b82f6; background: linear-gradient(135deg, #eff6ff, #dbeafe); }';
            html += '.start-option.detailed-review:hover { border-color: #2563eb; }';
            html += '.option-icon { font-size: 32px; margin-right: 16px; }';
            html += '.option-content { flex: 1; }';
            html += '.option-title { font-size: 18px; font-weight: 600; margin-bottom: 4px; }';
            html += '.option-desc { font-size: 14px; color: #6b7280; }';
            html += '</style>';

            html += getFooter();
            response.write(html);
        }

        function startDetailedQC(request, response) {
            var params = request.parameters;
            var qcId = params.qc_id;

            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
            qcHeader.setValue({fieldId: 'custrecord_qch_status', value: '2'});
            qcHeader.setValue({fieldId: 'custrecord_qch_inspector', value: runtime.getCurrentUser().id});
            qcHeader.setValue({fieldId: 'custrecord_qch_start_time', value: new Date()});
            qcHeader.save({ignoreMandatoryFields: true});

            response.write('<script>window.location.href="' + getSuiteletUrl('qc_line', {qc_id: qcId, line: 1}) + '";</script>');
        }

        function quickPassAllLines(request, response) {
            var params = request.parameters;
            var qcId = params.qc_id;

            // Load and update QC Header
            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
            var totalLines = parseInt(qcHeader.getValue('custrecord_qch_total_lines'));

            qcHeader.setValue({fieldId: 'custrecord_qch_status', value: '3'}); // Completed
            qcHeader.setValue({fieldId: 'custrecord_qch_inspector', value: runtime.getCurrentUser().id});
            qcHeader.setValue({fieldId: 'custrecord_qch_start_time', value: new Date()});
            qcHeader.setValue({fieldId: 'custrecord_qch_end_time', value: new Date()});
            qcHeader.setValue({fieldId: 'custrecord_qch_overall_result', value: '1'}); // Pass
            qcHeader.setValue({fieldId: 'custrecord_qch_passed_lines', value: totalLines});
            qcHeader.setValue({fieldId: 'custrecord_qch_failed_lines', value: 0});
            qcHeader.save({ignoreMandatoryFields: true});

            // Update all QC Lines to Pass
            var lineSearch = search.create({
                type: 'customrecord_qc_line',
                filters: [['custrecord_qcl_parent', 'anyof', qcId]],
                columns: ['custrecord_qcl_quantity']
            });

            lineSearch.run().each(function(line) {
                try {
                    record.submitFields({
                        type: 'customrecord_qc_line',
                        id: line.id,
                        values: {
                            'custrecord_qcl_visual_result': '1',
                            'custrecord_qcl_packaging_result': '1',
                            'custrecord_qcl_label_result': '1',
                            'custrecord_qcl_qty_result': '1',
                            'custrecord_qcl_verified_qty': parseFloat(line.getValue('custrecord_qcl_quantity')),
                            'custrecord_qcl_line_result': '1',
                            'custrecord_qcl_inspected_by': runtime.getCurrentUser().id,
                            'custrecord_qcl_inspected_date': new Date()
                        },
                        options: {ignoreMandatoryFields: true}
                    });
                } catch(e) {
                    log.error('Error updating QC line', e);
                }
                return true;
            });

            // Redirect to QC View
            response.write('<script>window.location.href="' + getSuiteletUrl('qc_view', {qc_id: qcId}) + '";</script>');
        }

        function renderQCLine(response, qcId, lineNum, editMode) {
            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
            var totalLines = parseInt(qcHeader.getValue('custrecord_qch_total_lines'));

            var qcLineSearch = search.create({
                type: 'customrecord_qc_line',
                filters: [
                    ['custrecord_qcl_parent', 'anyof', qcId],
                    'AND',
                    ['custrecord_qcl_line_number', 'equalto', lineNum]
                ],
                columns: ['custrecord_qcl_item', 'custrecord_qcl_item_description', 'custrecord_qcl_quantity',
                         'custrecord_qcl_visual_result', 'custrecord_qcl_visual_comments',
                         'custrecord_qcl_packaging_result', 'custrecord_qcl_packaging_comments',
                         'custrecord_qcl_label_result', 'custrecord_qcl_label_comments',
                         'custrecord_qcl_qty_result', 'custrecord_qcl_qty_comments',
                         'custrecord_qcl_verified_qty', 'custrecord_qcl_line_remarks']
            });

            var lineResults = qcLineSearch.run().getRange({start: 0, end: 1});
            if (lineResults.length === 0) {
                response.write('Line not found');
                return;
            }

            var qcLine = lineResults[0];
            var qcLineId = qcLine.id;
            var cachedData = getQCLineCache(qcId, lineNum);

            var html = getHeader('QC Line ' + lineNum + '/' + totalLines, null, true);

            // Progress Header
            html += '<div class="qc-progress-header">';
            html += '<div class="qc-info">';
            html += '<span class="qc-name">' + qcHeader.getValue('name') + '</span>';
            html += '<span class="qc-ir">' + qcHeader.getText('custrecord_qch_item_receipt') + '</span>';
            html += '</div>';
            html += '<div class="qc-step">';
            html += '<span class="step-current">' + lineNum + '</span>';
            html += '<span class="step-divider">/</span>';
            html += '<span class="step-total">' + totalLines + '</span>';
            html += '</div>';
            html += '</div>';

            // Progress Dots
            html += '<div class="progress-dots">';
            for (var i = 1; i <= Math.min(totalLines, 10); i++) {
                var dotClass = i < lineNum ? 'completed' : (i === lineNum ? 'current' : '');
                html += '<span class="dot ' + dotClass + '"></span>';
            }
            if (totalLines > 10) {
                html += '<span class="dot-more">+' + (totalLines - 10) + '</span>';
            }
            html += '</div>';

            // Item Card
            html += '<div class="item-card">';
            html += '<div class="item-name">' + qcLine.getText('custrecord_qcl_item') + '</div>';
            html += '<div class="item-desc">' + (qcLine.getValue('custrecord_qcl_item_description') || '') + '</div>';
            html += '<div class="item-qty">Quantity: <strong>' + qcLine.getValue('custrecord_qcl_quantity') + '</strong></div>';
            html += '</div>';

            // Form
            html += '<form method="POST" action="' + getSuiteletUrl('qc_line') + '" id="qcForm">';
            html += '<input type="hidden" name="qc_id" value="' + qcId + '">';
            html += '<input type="hidden" name="qc_line_id" value="' + qcLineId + '">';
            html += '<input type="hidden" name="line_num" value="' + lineNum + '">';
            html += '<input type="hidden" name="total_lines" value="' + totalLines + '">';
            html += '<input type="hidden" name="edit_mode" value="' + (editMode ? '1' : '0') + '">';

            // Get values from cache or record
            var visualResult = cachedData ? cachedData.visual_result : qcLine.getValue('custrecord_qcl_visual_result');
            var visualComments = cachedData ? cachedData.visual_comments : qcLine.getValue('custrecord_qcl_visual_comments');
            var packagingResult = cachedData ? cachedData.packaging_result : qcLine.getValue('custrecord_qcl_packaging_result');
            var packagingComments = cachedData ? cachedData.packaging_comments : qcLine.getValue('custrecord_qcl_packaging_comments');
            var labelResult = cachedData ? cachedData.label_result : qcLine.getValue('custrecord_qcl_label_result');
            var labelComments = cachedData ? cachedData.label_comments : qcLine.getValue('custrecord_qcl_label_comments');
            var qtyResult = cachedData ? cachedData.qty_result : qcLine.getValue('custrecord_qcl_qty_result');
            var qtyComments = cachedData ? cachedData.qty_comments : qcLine.getValue('custrecord_qcl_qty_comments');
            var verifiedQty = cachedData ? cachedData.verified_qty : qcLine.getValue('custrecord_qcl_verified_qty');
            var lineRemarks = cachedData ? cachedData.line_remarks : qcLine.getValue('custrecord_qcl_line_remarks');

            // Inspection Items
            html += '<div class="inspection-list">';
            html += renderInspectionItem('visual', 'Visual Inspection', '👁️', visualResult, visualComments);
            html += renderInspectionItem('packaging', 'Packaging', '📦', packagingResult, packagingComments);
            html += renderInspectionItem('label', 'Label/Barcode', '🏷️', labelResult, labelComments);
            html += renderInspectionItemWithQty('qty', 'Quantity', '🔢', qtyResult, qtyComments, verifiedQty || qcLine.getValue('custrecord_qcl_quantity'));
            html += '</div>';

            // Remarks
            html += '<div class="remarks-section">';
            html += '<label>Additional Remarks</label>';
            html += '<textarea name="line_remarks" class="remarks-input" placeholder="Any notes...">' + escapeHtml(lineRemarks || '') + '</textarea>';
            html += '</div>';

            // Navigation
            html += '<div class="qc-nav">';
            if (editMode) {
                // Edit mode - show Cancel and Save buttons
                html += '<a href="' + getSuiteletUrl('qc_summary', {qc_id: qcId, edit_mode: 1}) + '" class="nav-btn back">← Cancel</a>';
                html += '<button type="submit" name="nav_action" value="summary" class="nav-btn complete">Save ✓</button>';
            } else {
                // Normal mode
                if (lineNum > 1) {
                    html += '<button type="submit" name="nav_action" value="back" class="nav-btn back">← Back</button>';
                } else {
                    html += '<a href="' + getSuiteletUrl('quality') + '" class="nav-btn back">← Cancel</a>';
                }

                if (lineNum < totalLines) {
                    html += '<button type="submit" name="nav_action" value="next" class="nav-btn next">Next →</button>';
                } else {
                    html += '<button type="submit" name="nav_action" value="summary" class="nav-btn complete">Review ✓</button>';
                }
            }
            html += '</div>';

            html += '</form>';

            // Auto-select handling
            html += '<script>';
            html += 'document.querySelectorAll(".check-btn input").forEach(function(r){';
            html += 'r.addEventListener("change",function(){';
            html += 'var group=this.closest(".check-buttons");';
            html += 'group.querySelectorAll(".check-btn").forEach(function(b){b.classList.remove("selected");});';
            html += 'this.closest(".check-btn").classList.add("selected");';
            html += '});});';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        function renderInspectionItem(name, title, icon, savedResult, savedComments) {
            var html = '<div class="inspection-item">';
            html += '<div class="inspection-header">';
            html += '<span class="inspection-icon">' + icon + '</span>';
            html += '<span class="inspection-title">' + title + '</span>';
            html += '</div>';
            html += '<div class="check-buttons">';
            html += '<label class="check-btn pass ' + (savedResult === '1' ? 'selected' : '') + '">';
            html += '<input type="radio" name="' + name + '_result" value="1"' + (savedResult === '1' ? ' checked' : '') + '>';
            html += '<span>✓ Pass</span></label>';
            html += '<label class="check-btn fail ' + (savedResult === '2' ? 'selected' : '') + '">';
            html += '<input type="radio" name="' + name + '_result" value="2"' + (savedResult === '2' ? ' checked' : '') + '>';
            html += '<span>✗ Fail</span></label>';
            html += '<label class="check-btn na ' + (savedResult === '3' ? 'selected' : '') + '">';
            html += '<input type="radio" name="' + name + '_result" value="3"' + (savedResult === '3' ? ' checked' : '') + '>';
            html += '<span>N/A</span></label>';
            html += '</div>';
            html += '<input type="text" name="' + name + '_comments" class="comment-input" placeholder="Comments..." value="' + escapeHtml(savedComments || '') + '">';
            html += '</div>';
            return html;
        }

        function renderInspectionItemWithQty(name, title, icon, savedResult, savedComments, verifiedQty) {
            var html = '<div class="inspection-item">';
            html += '<div class="inspection-header">';
            html += '<span class="inspection-icon">' + icon + '</span>';
            html += '<span class="inspection-title">' + title + '</span>';
            html += '</div>';
            html += '<div class="check-buttons">';
            html += '<label class="check-btn pass ' + (savedResult === '1' ? 'selected' : '') + '">';
            html += '<input type="radio" name="' + name + '_result" value="1"' + (savedResult === '1' ? ' checked' : '') + '>';
            html += '<span>✓ Pass</span></label>';
            html += '<label class="check-btn fail ' + (savedResult === '2' ? 'selected' : '') + '">';
            html += '<input type="radio" name="' + name + '_result" value="2"' + (savedResult === '2' ? ' checked' : '') + '>';
            html += '<span>✗ Fail</span></label>';
            html += '</div>';
            html += '<div class="qty-verify">';
            html += '<input type="number" name="verified_qty" class="verified-qty" value="' + (verifiedQty || '') + '" placeholder="Verified Qty">';
            html += '<input type="text" name="' + name + '_comments" class="comment-input" placeholder="Comments..." value="' + escapeHtml(savedComments || '') + '">';
            html += '</div>';
            html += '</div>';
            return html;
        }

        function saveQCLineAndNavigate(request, response) {
            var params = request.parameters;
            var qcId = params.qc_id;
            var qcLineId = params.qc_line_id;
            var lineNum = parseInt(params.line_num);
            var totalLines = parseInt(params.total_lines);
            var navAction = params.nav_action;

            var lineData = {
                visual_result: params.visual_result,
                visual_comments: params.visual_comments,
                packaging_result: params.packaging_result,
                packaging_comments: params.packaging_comments,
                label_result: params.label_result,
                label_comments: params.label_comments,
                qty_result: params.qty_result,
                qty_comments: params.qty_comments,
                verified_qty: params.verified_qty,
                line_remarks: params.line_remarks
            };

            // Save to cache
            saveQCLineCache(qcId, lineNum, lineData);

            // Save to record
            saveQCLineRecord(qcLineId, lineData);

            // Update progress
            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
            var currentProgress = parseInt(qcHeader.getValue('custrecord_qch_current_line')) || 0;
            if (lineNum > currentProgress) {
                qcHeader.setValue({fieldId: 'custrecord_qch_current_line', value: lineNum});
                qcHeader.save({ignoreMandatoryFields: true});
            }

            // Check if in edit mode (editing completed QC)
            var editMode = params.edit_mode === '1';

            // Navigate
            var nextUrl;
            if (navAction === 'back') {
                if (lineNum <= 1) {
                    // Already at first line, go to summary
                    nextUrl = getSuiteletUrl('qc_summary', {qc_id: qcId, edit_mode: editMode ? 1 : 0});
                } else {
                    nextUrl = getSuiteletUrl('qc_line', {qc_id: qcId, line: lineNum - 1, edit_mode: editMode ? 1 : 0});
                }
            } else if (navAction === 'next') {
                if (lineNum >= totalLines) {
                    // Already at last line, go to summary
                    nextUrl = getSuiteletUrl('qc_summary', {qc_id: qcId, edit_mode: editMode ? 1 : 0});
                } else {
                    nextUrl = getSuiteletUrl('qc_line', {qc_id: qcId, line: lineNum + 1, edit_mode: editMode ? 1 : 0});
                }
            } else {
                // summary action or edit mode - go to summary or qc_view
                if (editMode) {
                    nextUrl = getSuiteletUrl('qc_view', {qc_id: qcId});
                } else {
                    nextUrl = getSuiteletUrl('qc_summary', {qc_id: qcId});
                }
            }

            response.write('<script>window.location.href="' + nextUrl + '";</script>');
        }

        function saveQCLineRecord(qcLineId, data) {
            var qcLine = record.load({type: 'customrecord_qc_line', id: qcLineId});

            if (data.visual_result) qcLine.setValue({fieldId: 'custrecord_qcl_visual_result', value: data.visual_result});
            qcLine.setValue({fieldId: 'custrecord_qcl_visual_comments', value: data.visual_comments || ''});

            if (data.packaging_result) qcLine.setValue({fieldId: 'custrecord_qcl_packaging_result', value: data.packaging_result});
            qcLine.setValue({fieldId: 'custrecord_qcl_packaging_comments', value: data.packaging_comments || ''});

            if (data.label_result) qcLine.setValue({fieldId: 'custrecord_qcl_label_result', value: data.label_result});
            qcLine.setValue({fieldId: 'custrecord_qcl_label_comments', value: data.label_comments || ''});

            if (data.qty_result) qcLine.setValue({fieldId: 'custrecord_qcl_qty_result', value: data.qty_result});
            qcLine.setValue({fieldId: 'custrecord_qcl_qty_comments', value: data.qty_comments || ''});
            if (data.verified_qty) qcLine.setValue({fieldId: 'custrecord_qcl_verified_qty', value: parseFloat(data.verified_qty)});

            qcLine.setValue({fieldId: 'custrecord_qcl_line_remarks', value: data.line_remarks || ''});

            // N/A ('3') is treated as Pass - line passes if no failures
            var anyFail = data.visual_result === '2' || data.packaging_result === '2' ||
                          data.label_result === '2' || data.qty_result === '2';
            // Check if all checks are completed (Pass '1' or N/A '3')
            var allCompleted = (data.visual_result === '1' || data.visual_result === '3') &&
                               (data.packaging_result === '1' || data.packaging_result === '3') &&
                               (data.label_result === '1' || data.label_result === '3') &&
                               (data.qty_result === '1' || data.qty_result === '3');

            // Line result: Fail if any fail, Pass if all completed with no fails, otherwise Pending
            qcLine.setValue({fieldId: 'custrecord_qcl_line_result', value: anyFail ? '2' : (allCompleted ? '1' : '3')});
            qcLine.setValue({fieldId: 'custrecord_qcl_inspected_by', value: runtime.getCurrentUser().id});
            qcLine.setValue({fieldId: 'custrecord_qcl_inspected_date', value: new Date()});

            qcLine.save({ignoreMandatoryFields: true});

            // Update QC Header with pass/fail totals
            var qcHeaderId = qcLine.getValue('custrecord_qcl_parent');
            if (qcHeaderId) {
                updateQCHeaderTotals(qcHeaderId);
            }
        }

        // Update QC Header with total passed and failed line counts and overall result
        function updateQCHeaderTotals(qcHeaderId) {
            try {
                var passCount = 0, failCount = 0, totalLines = 0;
                search.create({
                    type: 'customrecord_qc_line',
                    filters: [['custrecord_qcl_parent', 'anyof', qcHeaderId]],
                    columns: ['custrecord_qcl_line_result']
                }).run().each(function(line) {
                    totalLines++;
                    var lineResult = line.getValue('custrecord_qcl_line_result');
                    if (lineResult === '1') passCount++;
                    else if (lineResult === '2') failCount++;
                    return true;
                });

                // Calculate overall result
                // '1' = Pass (all lines passed), '2' = Fail (all lines failed), '3' = Partial (mix)
                var overallResult;
                if (failCount === 0 && passCount === totalLines) {
                    overallResult = '1'; // Pass - all lines passed
                } else if (passCount === 0 && failCount === totalLines) {
                    overallResult = '2'; // Fail - all lines failed
                } else if (failCount > 0) {
                    overallResult = '3'; // Partial - has some failures
                } else {
                    overallResult = '3'; // Partial - some lines still pending
                }

                record.submitFields({
                    type: 'customrecord_qc_header',
                    id: qcHeaderId,
                    values: {
                        'custrecord_qch_passed_lines': passCount,
                        'custrecord_qch_failed_lines': failCount,
                        'custrecord_qch_overall_result': overallResult
                    },
                    options: {ignoreMandatoryFields: true}
                });
                log.debug('Updated QC Header totals', {qcHeaderId: qcHeaderId, passCount: passCount, failCount: failCount, totalLines: totalLines, overallResult: overallResult});
            } catch(e) {
                log.error('Error updating QC Header totals', {qcHeaderId: qcHeaderId, error: e.message});
            }
        }

        function renderQCSummary(response, qcId, editMode) {
            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
            var totalLines = parseInt(qcHeader.getValue('custrecord_qch_total_lines'));

            var html = getHeader(editMode ? 'Edit QC Results' : 'QC Summary', null, true);

            var lineSearch = search.create({
                type: 'customrecord_qc_line',
                filters: [['custrecord_qcl_parent', 'anyof', qcId]],
                columns: [
                    search.createColumn({name: 'custrecord_qcl_line_number', sort: search.Sort.ASC}),
                    'custrecord_qcl_item', 'custrecord_qcl_line_result'
                ]
            });

            var lines = lineSearch.run().getRange({start: 0, end: 100});
            var passCount = 0, failCount = 0;

            lines.forEach(function(line) {
                var lineResult = line.getValue('custrecord_qcl_line_result');
                if (lineResult === '1') passCount++;
                else if (lineResult === '2') failCount++;
            });

            // Summary Header
            html += '<div class="summary-header">';
            html += '<h1>' + (editMode ? 'Edit QC Results' : 'Review & Complete') + '</h1>';
            html += '<p>' + qcHeader.getValue('name') + '</p>';
            html += '</div>';

            // Stats
            html += '<div class="summary-stats">';
            html += '<div class="stat pass"><span class="stat-num">' + passCount + '</span><span class="stat-label">Passed</span></div>';
            html += '<div class="stat fail"><span class="stat-num">' + failCount + '</span><span class="stat-label">Failed</span></div>';
            html += '<div class="stat total"><span class="stat-num">' + totalLines + '</span><span class="stat-label">Total</span></div>';
            html += '</div>';

            // Line List
            html += '<div class="summary-lines">';
            lines.forEach(function(line) {
                var lineResult = line.getValue('custrecord_qcl_line_result');
                var resultClass = lineResult === '1' ? 'pass' : (lineResult === '2' ? 'fail' : 'pending');
                var resultIcon = lineResult === '1' ? '✓' : (lineResult === '2' ? '✗' : '?');

                html += '<div class="summary-line ' + resultClass + '">';
                html += '<span class="line-icon">' + resultIcon + '</span>';
                html += '<div class="line-info">';
                html += '<span class="line-num">Line ' + line.getValue('custrecord_qcl_line_number') + '</span>';
                html += '<span class="line-item">' + line.getText('custrecord_qcl_item') + '</span>';
                html += '</div>';
                html += '<a href="' + getSuiteletUrl('qc_line', {qc_id: qcId, line: line.getValue('custrecord_qcl_line_number'), edit_mode: editMode ? 1 : 0}) + '" class="edit-link">Edit</a>';
                html += '</div>';
            });
            html += '</div>';

            if (editMode) {
                // Edit mode - just save and return buttons
                html += '<form method="POST" action="' + getSuiteletUrl('qc_update_counts') + '">';
                html += '<input type="hidden" name="qc_id" value="' + qcId + '">';
                html += '<input type="hidden" name="pass_count" value="' + passCount + '">';
                html += '<input type="hidden" name="fail_count" value="' + failCount + '">';

                html += '<div class="form-actions">';
                html += '<button type="submit" class="btn btn-success btn-block btn-lg">✓ Save Changes</button>';
                html += '<a href="' + getSuiteletUrl('qc_view', {qc_id: qcId}) + '" class="btn btn-secondary btn-block">Cancel</a>';
                html += '</div>';
                html += '</form>';
            } else {
                // Normal flow - Complete form
                html += '<form method="POST" action="' + getSuiteletUrl('qc_complete') + '">';
                html += '<input type="hidden" name="qc_id" value="' + qcId + '">';
                html += '<input type="hidden" name="pass_count" value="' + passCount + '">';
                html += '<input type="hidden" name="fail_count" value="' + failCount + '">';

                html += '<div class="remarks-section">';
                html += '<label>Final Remarks</label>';
                html += '<textarea name="final_remarks" class="remarks-input" placeholder="Overall remarks...">' + escapeHtml(qcHeader.getValue('custrecord_qch_remarks') || '') + '</textarea>';
                html += '</div>';

                html += '<div class="form-actions">';
                html += '<button type="submit" class="btn btn-success btn-block btn-lg">Complete Quality Check</button>';
                html += '</div>';

                html += '</form>';
            }

            html += getFooter();
            response.write(html);
        }

        function completeQualityCheck(request, response) {
            var params = request.parameters;
            var qcId = params.qc_id;
            var passCount = parseInt(params.pass_count);
            var failCount = parseInt(params.fail_count);

            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
            var totalLines = parseInt(qcHeader.getValue('custrecord_qch_total_lines'));

            var overallResult;
            if (failCount === 0) {
                overallResult = '1';
            } else if (passCount === 0) {
                overallResult = '2';
            } else {
                overallResult = '3';
            }

            qcHeader.setValue({fieldId: 'custrecord_qch_status', value: '3'});
            qcHeader.setValue({fieldId: 'custrecord_qch_overall_result', value: overallResult});
            qcHeader.setValue({fieldId: 'custrecord_qch_passed_lines', value: passCount});
            qcHeader.setValue({fieldId: 'custrecord_qch_failed_lines', value: failCount});
            qcHeader.setValue({fieldId: 'custrecord_qch_end_time', value: new Date()});
            qcHeader.setValue({fieldId: 'custrecord_qch_remarks', value: params.final_remarks || ''});
            qcHeader.save({ignoreMandatoryFields: true});

            clearQCCache(qcId, totalLines);

            response.write('<script>window.location.href="' + getSuiteletUrl('qc_view', {qc_id: qcId}) + '";</script>');
        }

        // Update QC counts when editing a completed QC
        function updateQCCounts(request, response) {
            var params = request.parameters;
            var qcId = params.qc_id;
            var passCount = parseInt(params.pass_count);
            var failCount = parseInt(params.fail_count);

            // Recalculate overall result
            var overallResult;
            if (failCount === 0) {
                overallResult = '1'; // Pass
            } else if (passCount === 0) {
                overallResult = '2'; // Fail
            } else {
                overallResult = '3'; // Partial
            }

            // Update QC header with new counts and ensure status is Completed
            record.submitFields({
                type: 'customrecord_qc_header',
                id: qcId,
                values: {
                    'custrecord_qch_status': '3', // Completed
                    'custrecord_qch_overall_result': overallResult,
                    'custrecord_qch_passed_lines': passCount,
                    'custrecord_qch_failed_lines': failCount
                }
            });

            response.write('<script>window.location.href="' + getSuiteletUrl('qc_view', {qc_id: qcId}) + '";</script>');
        }

        function renderQCView(response, qcId) {
            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});

            var html = getHeader('QC Report', null, true);

            var overallResult = qcHeader.getText('custrecord_qch_overall_result');
            var resultClass = overallResult === 'Pass' ? 'pass' : (overallResult === 'Fail' ? 'fail' : 'partial');
            var passCount = parseInt(qcHeader.getValue('custrecord_qch_passed_lines')) || 0;

            html += '<div class="result-page ' + resultClass + '">';
            html += '<div class="result-icon">' + (overallResult === 'Pass' ? '✓' : (overallResult === 'Fail' ? '✗' : '◐')) + '</div>';
            html += '<div class="result-text">' + overallResult + '</div>';
            html += '<div class="result-qc">QC-' + qcId + '</div>';
            html += '</div>';

            html += '<div class="result-details">';
            html += '<div class="detail-row"><span>Item Receipt</span><span>' + qcHeader.getText('custrecord_qch_item_receipt') + '</span></div>';
            html += '<div class="detail-row"><span>Inspector</span><span>' + qcHeader.getText('custrecord_qch_inspector') + '</span></div>';
            html += '<div class="detail-row"><span>Passed Lines</span><span class="success">' + qcHeader.getValue('custrecord_qch_passed_lines') + '</span></div>';
            html += '<div class="detail-row"><span>Failed Lines</span><span class="danger">' + qcHeader.getValue('custrecord_qch_failed_lines') + '</span></div>';
            html += '</div>';

            if (qcHeader.getValue('custrecord_qch_remarks')) {
                html += '<div class="remarks-card">';
                html += '<div class="remarks-label">Remarks</div>';
                html += '<div class="remarks-text">' + escapeHtml(qcHeader.getValue('custrecord_qch_remarks')) + '</div>';
                html += '</div>';
            }

            html += '<div class="action-buttons">';

            // Show Bin Put-Away option if there are passed lines with bins
            var hasPendingPutaway = passCount > 0 ? checkPendingPutaway(qcId) : false;
            if (passCount > 0) {
                if (hasPendingPutaway) {
                    html += '<a href="' + getSuiteletUrl('putaway', {qc_id: qcId}) + '" class="btn btn-warning btn-block btn-lg">📦 Start Bin Put-Away</a>';
                } else {
                    html += '<div class="putaway-complete-badge">✓ Bin Put-Away Completed</div>';
                }
            }

            // Re-Edit button - only show if bin put-away is not yet completed (or no passed lines to put away)
            if (passCount === 0 || hasPendingPutaway) {
                html += '<a href="' + getSuiteletUrl('reopen_qc', {qc_id: qcId}) + '" class="btn btn-edit btn-block">✏️ Re-Edit Results</a>';
            }

            html += '<a href="' + getSuiteletUrl('quality') + '" class="btn btn-primary btn-block">Back to Quality</a>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-secondary btn-block">Back to Home</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // Reopen a completed QC for editing (keeps status as Completed)
        function reopenQCForEdit(response, qcId) {
            // Just redirect to QC summary page for editing - don't change status
            response.write('<script>window.location.href="' + getSuiteletUrl('qc_summary', {qc_id: qcId, edit_mode: 1}) + '";</script>');
        }

        // Check if there are items with pending put-away by comparing IR inventory with existing bin transfers
        function checkPendingPutaway(qcId) {
            try {
                var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
                var irId = qcHeader.getValue('custrecord_qch_item_receipt');
                if (!irId) return false;

                // Get passed QC lines count
                var passedCount = 0;
                search.create({
                    type: 'customrecord_qc_line',
                    filters: [
                        ['custrecord_qcl_parent', 'anyof', qcId],
                        'AND',
                        ['custrecord_qcl_line_result', 'anyof', '1'] // Pass
                    ],
                    columns: ['internalid']
                }).run().each(function() {
                    passedCount++;
                    return true;
                });

                if (passedCount === 0) return false;

                // Get pending lines
                var pending = getPendingPutawayItems(irId, qcId);
                // Check if any lines have pending serials or bins
                return pending.lines.some(function(line) {
                    return line.serials.length > 0 || line.fromBins.length > 0;
                });
            } catch(e) {
                log.error('Error checking pending putaway', e);
                return false;
            }
        }

        // Get QC lines pending put-away (each QC line is a separate entry)
        function getPendingPutawayItems(irId, qcId) {
            var result = {
                lines: [],           // Each QC line: {qcLineId, lineNum, itemId, itemText, isSerialized, qty, serials:[], fromBins:[]}
                locationId: null
            };

            try {
                var irRec = record.load({type: record.Type.ITEM_RECEIPT, id: irId});

                // Get location from IR
                result.locationId = irRec.getValue('location');
                if (!result.locationId) {
                    result.locationId = irRec.getSublistValue({sublistId: 'item', fieldId: 'location', line: 0});
                }

                // Build item name lookup cache
                var itemNameCache = {};
                function getItemName(itemId) {
                    if (!itemId) return 'Unknown';
                    if (itemNameCache[itemId]) return itemNameCache[itemId];
                    try {
                        var itemLookup = search.lookupFields({
                            type: search.Type.ITEM,
                            id: itemId,
                            columns: ['itemid', 'displayname']
                        });
                        var name = itemLookup.displayname || itemLookup.itemid || ('Item ' + itemId);
                        itemNameCache[itemId] = name;
                        return name;
                    } catch(e) {
                        itemNameCache[itemId] = 'Item ' + itemId;
                        return itemNameCache[itemId];
                    }
                }

                // Get existing bin transfers from IR to track what's already transferred
                var existingBinTransfers = [];
                try {
                    var btField = irRec.getValue('custbody_bin_trnasfer_list');
                    log.audit('RAW custbody_bin_trnasfer_list value from IR', {
                        irId: irId,
                        rawValue: btField,
                        type: typeof btField,
                        isArray: Array.isArray(btField)
                    });
                    if (btField) {
                        existingBinTransfers = Array.isArray(btField) ? btField : [btField];
                    }
                    log.audit('Parsed bin transfers linked to IR', {irId: irId, binTransferIds: existingBinTransfers, count: existingBinTransfers.length});
                } catch(e) {
                    log.error('Error getting bin transfer list from IR', {error: e.message, stack: e.stack});
                }

                // Build map of what's been transferred (by serial text and by item+bin)
                var transferredSerials = {};   // serialText -> true
                var transferredQtyByItemBin = {}; // itemId_binId -> qty

                existingBinTransfers.forEach(function(btId) {
                    if (!btId) return;
                    try {
                        var btRec = record.load({type: record.Type.BIN_TRANSFER, id: btId});
                        var btLineCount = btRec.getLineCount({sublistId: 'inventory'});
                        log.debug('Processing bin transfer', {btId: btId, lineCount: btLineCount});
                        for (var li = 0; li < btLineCount; li++) {
                            var btItemId = btRec.getSublistValue({sublistId: 'inventory', fieldId: 'item', line: li});
                            try {
                                var btInvDetail = btRec.getSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail', line: li});
                                if (btInvDetail) {
                                    var assignCount = btInvDetail.getLineCount({sublistId: 'inventoryassignment'});
                                    for (var ai = 0; ai < assignCount; ai++) {
                                        var serialId = btInvDetail.getSublistValue({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', line: ai});
                                        var serialText = btInvDetail.getSublistText({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', line: ai});
                                        var fromBin = btInvDetail.getSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', line: ai});
                                        var qty = parseFloat(btInvDetail.getSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', line: ai})) || 0;
                                        if (serialId || serialText) {
                                            transferredSerials[serialId] = true;
                                            if (serialText) transferredSerials[serialText] = true;
                                            log.debug('Marked serial as transferred', {btId: btId, serialId: serialId, serialText: serialText});
                                        } else if (fromBin) {
                                            var key = btItemId + '_' + fromBin;
                                            if (!transferredQtyByItemBin[key]) transferredQtyByItemBin[key] = 0;
                                            transferredQtyByItemBin[key] += qty;
                                            log.debug('Added transferred qty', {btId: btId, itemId: btItemId, fromBin: fromBin, qty: qty, totalForKey: transferredQtyByItemBin[key]});
                                        }
                                    }
                                }
                            } catch(e) {
                                log.debug('Error reading inventory detail from BT', {btId: btId, line: li, error: e.message});
                            }
                        }
                    } catch(e) {
                        log.debug('Error loading bin transfer', {btId: btId, error: e.message});
                    }
                });

                log.debug('Transferred serials', JSON.stringify(Object.keys(transferredSerials)));
                log.debug('Transferred qty by bin', JSON.stringify(transferredQtyByItemBin));

                // Get ALL passed QC lines (each as separate entry)
                var qcLines = [];
                try {
                    search.create({
                        type: 'customrecord_qc_line',
                        filters: [
                            ['custrecord_qcl_parent', 'anyof', qcId],
                            'AND',
                            ['custrecord_qcl_line_result', 'anyof', '1']
                        ],
                        columns: [
                            search.createColumn({name: 'custrecord_qcl_line_number', sort: search.Sort.ASC}),
                            'custrecord_qcl_item',
                            'custrecord_qcl_quantity',
                            'custrecord_is_serial'
                        ]
                    }).run().each(function(r) {
                        var itemId = r.getValue('custrecord_qcl_item');
                        var isSerialVal = r.getValue('custrecord_is_serial');
                        qcLines.push({
                            qcLineId: r.id,
                            lineNum: parseInt(r.getValue('custrecord_qcl_line_number')) || 0,
                            itemId: itemId,
                            itemText: getItemName(itemId),
                            qty: parseFloat(r.getValue('custrecord_qcl_quantity')) || 0,
                            isSerialized: isSerialVal === true || isSerialVal === 'T',
                            serials: [],
                            fromBins: []
                        });
                        return true;
                    });
                } catch(searchErr) {
                    log.debug('Search error', searchErr.message);
                    // Fallback without is_serial field
                    search.create({
                        type: 'customrecord_qc_line',
                        filters: [
                            ['custrecord_qcl_parent', 'anyof', qcId],
                            'AND',
                            ['custrecord_qcl_line_result', 'anyof', '1']
                        ],
                        columns: [
                            search.createColumn({name: 'custrecord_qcl_line_number', sort: search.Sort.ASC}),
                            'custrecord_qcl_item',
                            'custrecord_qcl_quantity'
                        ]
                    }).run().each(function(r) {
                        var itemId = r.getValue('custrecord_qcl_item');
                        qcLines.push({
                            qcLineId: r.id,
                            lineNum: parseInt(r.getValue('custrecord_qcl_line_number')) || 0,
                            itemId: itemId,
                            itemText: getItemName(itemId),
                            qty: parseFloat(r.getValue('custrecord_qcl_quantity')) || 0,
                            isSerialized: false,
                            serials: [],
                            fromBins: []
                        });
                        return true;
                    });
                }

                log.debug('QC Lines found', qcLines.length);

                // Build map of IR inventory by item (serials and bins)
                // Track both original counts and remaining (pending) items
                var irInventory = {}; // itemId -> {serials: [], bins: [], originalSerialCount: 0, originalBinCount: 0}
                var irLineCount = irRec.getLineCount({sublistId: 'item'});

                for (var li = 0; li < irLineCount; li++) {
                    var itemId = irRec.getSublistValue({sublistId: 'item', fieldId: 'item', line: li});
                    if (!irInventory[itemId]) {
                        irInventory[itemId] = {serials: [], bins: [], originalSerialCount: 0, originalBinCount: 0};
                    }

                    try {
                        var invDetail = irRec.getSublistSubrecord({sublistId: 'item', fieldId: 'inventorydetail', line: li});
                        if (invDetail) {
                            var assignCount = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                            for (var ai = 0; ai < assignCount; ai++) {
                                var binId = invDetail.getSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', line: ai});
                                var binName = invDetail.getSublistText({sublistId: 'inventoryassignment', fieldId: 'binnumber', line: ai});
                                var assignQty = parseFloat(invDetail.getSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', line: ai})) || 1;
                                var serialText = invDetail.getSublistText({sublistId: 'inventoryassignment', fieldId: 'receiptinventorynumber', line: ai}) ||
                                                 invDetail.getSublistValue({sublistId: 'inventoryassignment', fieldId: 'receiptinventorynumber', line: ai});
                                var serialId = null;

                                // Look up serial ID if we have text
                                if (serialText) {
                                    // Track original serial count BEFORE filtering
                                    irInventory[itemId].originalSerialCount++;

                                    try {
                                        var snSearch = search.create({
                                            type: 'inventorynumber',
                                            filters: [['inventorynumber', 'is', serialText], 'AND', ['item', 'anyof', itemId]],
                                            columns: ['internalid']
                                        });
                                        var snResult = snSearch.run().getRange({start: 0, end: 1});
                                        if (snResult.length > 0) serialId = snResult[0].id;
                                    } catch(e) {}

                                    // Check if this serial was already transferred
                                    var isTransferredById = serialId && transferredSerials[serialId];
                                    var isTransferredByText = serialText && transferredSerials[serialText];
                                    log.debug('Checking serial from IR', {
                                        serialText: serialText,
                                        serialId: serialId,
                                        isTransferredById: isTransferredById,
                                        isTransferredByText: isTransferredByText,
                                        transferredSerialsKeys: Object.keys(transferredSerials)
                                    });

                                    // Add serial if not already transferred
                                    if (!isTransferredById && !isTransferredByText) {
                                        irInventory[itemId].serials.push({
                                            serialId: serialId,
                                            serialText: serialText,
                                            fromBinId: binId,
                                            fromBinName: binName || 'N/A'
                                        });
                                        log.debug('Added serial to pending list', {serialText: serialText, serialId: serialId});
                                    } else {
                                        log.debug('Serial already transferred - SKIPPED', {serialText: serialText, serialId: serialId});
                                    }
                                } else if (binId) {
                                    // Non-serialized - add bin qty
                                    // Track original bin count BEFORE any calculations
                                    irInventory[itemId].originalBinCount++;

                                    var key = itemId + '_' + binId;
                                    var alreadyTransferred = transferredQtyByItemBin[key] || 0;
                                    var existingBin = irInventory[itemId].bins.find(function(b) { return b.fromBinId === binId; });
                                    if (existingBin) {
                                        existingBin.receivedQty += assignQty;
                                    } else {
                                        irInventory[itemId].bins.push({
                                            fromBinId: binId,
                                            fromBinName: binName || 'N/A',
                                            receivedQty: assignQty,
                                            transferredQty: alreadyTransferred
                                        });
                                    }
                                }
                            }
                        }
                    } catch(e) {
                        log.debug('Error getting inventory detail', e.message);
                    }
                }

                log.debug('IR Inventory map', JSON.stringify(irInventory));

                // Now match QC lines with IR inventory
                qcLines.forEach(function(qcLine) {
                    var inv = irInventory[qcLine.itemId];

                    if (inv) {
                        // Copy pending (non-transferred) serials to QC line
                        if (inv.serials.length > 0) {
                            qcLine.serials = inv.serials.slice(); // Copy array
                            qcLine.isSerialized = true;
                        }

                        // Copy bins with remaining qty
                        inv.bins.forEach(function(bin) {
                            var remaining = bin.receivedQty - bin.transferredQty;
                            if (remaining > 0) {
                                qcLine.fromBins.push({
                                    fromBinId: bin.fromBinId,
                                    fromBinName: bin.fromBinName,
                                    availableQty: remaining
                                });
                            }
                        });
                    }

                    // Check if there's anything left to transfer
                    qcLine.hasPendingTransfer = qcLine.serials.length > 0 || qcLine.fromBins.length > 0;

                    // Use the original counts tracked during IR inventory building
                    // These counts represent what was ORIGINALLY received (before transfers)
                    var originalSerialCount = inv ? inv.originalSerialCount : 0;
                    var originalBinCount = inv ? inv.originalBinCount : 0;
                    var hadInventoryDetail = originalSerialCount > 0 || originalBinCount > 0;

                    // noBinAssigned = item was never in IR inventory detail (no bins/serials ever received)
                    qcLine.noBinAssigned = !inv || !hadInventoryDetail;

                    // allTransferred = item HAD inventory but everything is now transferred
                    qcLine.allTransferred = hadInventoryDetail && !qcLine.hasPendingTransfer;

                    log.debug('QC Line status', {
                        lineNum: qcLine.lineNum,
                        itemId: qcLine.itemId,
                        originalSerialCount: originalSerialCount,
                        originalBinCount: originalBinCount,
                        pendingSerials: qcLine.serials.length,
                        pendingBins: qcLine.fromBins.length,
                        hadInventoryDetail: hadInventoryDetail,
                        hasPendingTransfer: qcLine.hasPendingTransfer,
                        noBinAssigned: qcLine.noBinAssigned,
                        allTransferred: qcLine.allTransferred
                    });

                    // Add ALL QC lines to result (we'll show status in UI)
                    result.lines.push(qcLine);
                });

                log.debug('Final result', {lineCount: result.lines.length, lines: JSON.stringify(result.lines)});

            } catch(e) {
                log.error('Error getting pending putaway items', {error: e.message, stack: e.stack});
            }

            return result;
        }

        // ==================== BIN PUT-AWAY MODULE (Scanner-Based) ====================
        function renderBinPutaway(response, qcId) {
            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
            var irId = qcHeader.getValue('custrecord_qch_item_receipt');
            var irText = qcHeader.getText('custrecord_qch_item_receipt');

            // Get pending QC lines (each line is separate)
            var pending = getPendingPutawayItems(irId, qcId);
            var lines = pending.lines;
            var locationId = pending.locationId;

            // Load existing draft (persisted transfer items)
            var draftTransferItems = [];
            try {
                var draftData = getPutawayDraft(qcId);
                if (draftData && Array.isArray(draftData.transferItems)) {
                    draftTransferItems = draftData.transferItems;
                    log.debug('Loaded putaway draft', {qcId: qcId, itemCount: draftTransferItems.length});
                }
            } catch(draftErr) {
                log.error('Error loading putaway draft', {qcId: qcId, error: draftErr.message});
                draftTransferItems = [];
            }

            // Get storage bins (type 3)
            var storageBins = getBinsByType(locationId, '3');

            // Calculate totals for display
            var totalSerials = 0;
            var totalRegularQty = 0;
            var pendingLineCount = 0;
            var completedLineCount = 0;
            var noBinLineCount = 0;
            lines.forEach(function(line) {
                totalSerials += line.serials.length;
                line.fromBins.forEach(function(b) { totalRegularQty += b.availableQty; });
                if (line.noBinAssigned) {
                    noBinLineCount++;
                } else if (line.hasPendingTransfer) {
                    pendingLineCount++;
                } else {
                    completedLineCount++;
                }
            });
            var totalPendingItems = totalSerials + totalRegularQty;

            log.debug('Bin Put-Away Data', {
                qcId: qcId, irId: irId, lineCount: lines.length,
                pendingLines: pendingLineCount, completedLines: completedLineCount, noBinLines: noBinLineCount,
                pendingSerials: totalSerials, pendingRegularQty: totalRegularQty
            });

            var html = getHeader('Bin Put-Away', null, true);

            // ==================== TOP BAR ====================
            html += '<div class="putaway-topbar">';
            html += '<div class="putaway-info">';
            html += '<a href="' + getSuiteletUrl('qc_view', {qc_id: qcId}) + '" class="back-link">←</a>';
            html += '<div class="putaway-title">';
            html += '<div class="putaway-heading">📦 Bin Put-Away</div>';
            html += '<div class="putaway-subtext">QC-' + qcId + ' • ' + escapeHtml(irText || 'IR-' + irId) + '</div>';
            html += '</div>';
            html += '</div>';
            html += '<button type="button" class="summary-btn" id="summaryBtn" onclick="showSummary()">';
            html += '<span class="summary-icon">📋</span>';
            html += '<span class="summary-count" id="itemCount">0</span>';
            html += '</button>';
            html += '</div>';

            // Check if all done or no pending items
            if (lines.length === 0 || pendingLineCount === 0) {
                html += '<div class="putaway-complete">';
                if (lines.length === 0) {
                    html += '<div class="complete-icon">⚠️</div>';
                    html += '<div class="complete-title">No Passed Items</div>';
                    html += '<div class="complete-desc">No QC lines have passed inspection yet. Complete QC first.</div>';
                } else if (completedLineCount > 0 && noBinLineCount === 0) {
                    html += '<div class="complete-icon">✓</div>';
                    html += '<div class="complete-title">Bin Put-Away Complete</div>';
                    html += '<div class="complete-desc">All ' + completedLineCount + ' bin-enabled items have been transferred to storage bins.</div>';
                } else if (noBinLineCount > 0 && completedLineCount === 0) {
                    html += '<div class="complete-icon">⚠️</div>';
                    html += '<div class="complete-title">No Bins to Transfer</div>';
                    html += '<div class="complete-desc">' + noBinLineCount + ' items have no bins assigned during receiving.</div>';
                } else {
                    html += '<div class="complete-icon">✓</div>';
                    html += '<div class="complete-title">Bin Put-Away Complete</div>';
                    html += '<div class="complete-desc">' + completedLineCount + ' items transferred. ' + noBinLineCount + ' items had no bins assigned.</div>';
                }
                html += '<a href="' + getSuiteletUrl('qc_view', {qc_id: qcId}) + '" class="btn-done">Back to QC Report</a>';
                html += '</div>';
                html += getFooter();
                response.write(html);
                return;
            }

            // Form
            html += '<form method="POST" action="' + getSuiteletUrl('putaway_process') + '" id="putawayForm">';
            html += '<input type="hidden" name="qc_id" value="' + qcId + '">';
            html += '<input type="hidden" name="ir_id" value="' + irId + '">';
            html += '<input type="hidden" name="location_id" value="' + locationId + '">';
            html += '<div id="formData"></div>';

            // ==================== PAGE: MAIN (QC Line List) ====================
            html += '<div class="putaway-page" id="page_main">';

            // Stats bar showing transfer status
            html += '<div class="putaway-stats">';
            html += '<div class="stat-item pending"><span class="stat-value">' + pendingLineCount + '</span><span class="stat-label">Pending</span></div>';
            html += '<div class="stat-item completed"><span class="stat-value">' + completedLineCount + '</span><span class="stat-label">Transferred</span></div>';
            if (noBinLineCount > 0) {
                html += '<div class="stat-item nobin"><span class="stat-value">' + noBinLineCount + '</span><span class="stat-label">No Bin</span></div>';
            }
            html += '<div class="stat-item total"><span class="stat-value">' + totalPendingItems + '</span><span class="stat-label">' + (totalSerials > 0 ? 'Serials' : 'Units') + ' Left</span></div>';
            html += '</div>';

            html += '<div class="scan-section">';
            html += '<div class="scan-label">SCAN ITEM NAME</div>';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="mainInput" class="scan-input" placeholder="Scan item name..." autocomplete="off" autofocus>';
            html += '<button type="button" class="camera-btn" onclick="openPutawayScannerFor(\'main\')" title="Scan barcode">📷</button>';
            html += '</div>';
            html += '<input type="file" id="barcodeMainInput" accept="image/*" capture="environment" style="display:none;" onchange="processPutawayBarcode(this, \'main\')">';
            html += '<div class="scan-feedback" id="mainFeedback"></div>';
            html += '</div>';
            html += '<div class="pending-section">';
            html += '<div class="pending-header">';
            html += '<span class="pending-title">QC Lines to Put Away</span>';
            html += '<span class="pending-stats">' + lines.length + ' lines</span>';
            html += '</div>';
            html += '<div class="pending-list" id="itemList">';
            lines.forEach(function(line, idx) {
                if (line.allTransferred) {
                    // Line already fully transferred
                    html += '<div class="pending-row completed">';
                    html += '<div class="row-main">';
                    html += '<div class="row-line-num">Line #' + line.lineNum + '</div>';
                    html += '<div class="row-item-name">' + escapeHtml(line.itemText) + '</div>';
                    html += '<div class="row-qty-info row-success">✓ Already transferred</div>';
                    html += '</div>';
                    html += '<div class="row-right"><span class="row-status">Done</span></div>';
                    html += '</div>';
                } else if (line.noBinAssigned) {
                    // Line with no bin assigned during receiving
                    html += '<div class="pending-row no-bin">';
                    html += '<div class="row-main">';
                    html += '<div class="row-line-num">Line #' + line.lineNum + '</div>';
                    html += '<div class="row-item-name">' + escapeHtml(line.itemText) + '</div>';
                    html += '<div class="row-qty-info row-warning">⚠️ No bin assigned during receiving</div>';
                    html += '</div>';
                    html += '<div class="row-right"><span class="row-status">N/A</span></div>';
                    html += '</div>';
                } else if (line.hasPendingTransfer) {
                    // Line with pending transfer
                    var pendingCount = line.serials.length > 0 ? line.serials.length + ' serials' : line.fromBins.reduce(function(s,b){return s+b.availableQty;},0) + ' units';
                    html += '<div class="pending-row" onclick="selectLine(' + idx + ')">';
                    html += '<div class="row-main">';
                    html += '<div class="row-line-num">Line #' + line.lineNum + '</div>';
                    html += '<div class="row-item-name">' + escapeHtml(line.itemText) + '</div>';
                    html += '<div class="row-qty-info">' + (line.serials.length > 0 ? '🔢 ' : '📦 ') + pendingCount + '</div>';
                    html += '</div>';
                    html += '<div class="row-right"><span class="row-arrow">→</span></div>';
                    html += '</div>';
                } else {
                    // Fallback - no action needed
                    html += '<div class="pending-row completed">';
                    html += '<div class="row-main">';
                    html += '<div class="row-line-num">Line #' + line.lineNum + '</div>';
                    html += '<div class="row-item-name">' + escapeHtml(line.itemText) + '</div>';
                    html += '<div class="row-qty-info row-success">✓ Complete</div>';
                    html += '</div>';
                    html += '<div class="row-right"><span class="row-status">Done</span></div>';
                    html += '</div>';
                }
            });
            html += '</div></div></div>';

            // ==================== PAGE: ITEM DETAIL (Serials or Bins) ====================
            html += '<div class="putaway-page" id="page_item" style="display:none;">';
            html += '<div class="detail-card" id="itemCard"></div>';
            html += '<div class="item-detail-section" id="itemDetailSection"></div>';
            html += '<div class="detail-actions">';
            html += '<button type="button" class="btn-cancel" onclick="backToMain()">← Back to Items</button>';
            html += '</div>';
            html += '</div>';

            // ==================== PAGE: SERIAL BIN SELECT ====================
            html += '<div class="putaway-page" id="page_serial_bin" style="display:none;">';
            html += '<div class="detail-card" id="serialCard"></div>';
            html += '<div class="bin-select-section">';
            html += '<div class="bin-label">SCAN STORAGE BIN</div>';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="serialBinInput" class="scan-input" placeholder="Scan storage bin..." autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openPutawayScannerFor(\'tobin\')" title="Scan barcode">📷</button>';
            html += '</div>';
            html += '<input type="file" id="barcodeToBinPutaway" accept="image/*" capture="environment" style="display:none;" onchange="processPutawayBarcode(this, \'tobin\')">';
            html += '<div class="scan-feedback" id="serialBinFeedback"></div>';
            html += '<div class="bin-options">';
            storageBins.forEach(function(b) {
                html += '<button type="button" class="bin-option" onclick="confirmSerialBin(\'' + b.id + '\',\'' + escapeHtml(b.name) + '\')">' + escapeHtml(b.name) + '</button>';
            });
            if (storageBins.length === 0) html += '<div class="no-bins">No storage bins available</div>';
            html += '</div></div>';
            html += '<div class="detail-actions">';
            html += '<button type="button" class="btn-cancel" onclick="backToItem()">← Back</button>';
            html += '</div>';
            html += '</div>';

            // ==================== PAGE: REGULAR QTY+BIN ====================
            html += '<div class="putaway-page" id="page_regular" style="display:none;">';
            html += '<div class="detail-card" id="regularCard"></div>';
            html += '<div class="qty-select-section">';
            html += '<div class="from-info"><span class="from-label">From Bin:</span><span class="from-bin" id="fromBinName"></span><span class="avail-label">Available:</span><span class="avail-qty" id="availQty"></span></div>';
            html += '<div class="step-label">STEP 1: SCAN OR ENTER QUANTITY</div>';
            html += '<div class="qty-input-section">';
            html += '<input type="text" id="qtyScanInput" class="scan-input" placeholder="Scan quantity barcode..." autocomplete="off" inputmode="numeric">';
            html += '<div class="qty-or-divider"><span>or use stepper</span></div>';
            html += '<div class="qty-stepper">';
            html += '<button type="button" class="stepper-btn" onclick="adjustQty(-1)">−</button>';
            html += '<input type="number" id="transferQty" class="stepper-input" value="1" min="1" inputmode="numeric">';
            html += '<button type="button" class="stepper-btn" onclick="adjustQty(1)">+</button>';
            html += '<button type="button" class="stepper-max" onclick="setMaxQty()">MAX</button>';
            html += '<button type="button" class="stepper-confirm" onclick="confirmQty()">✓</button>';
            html += '</div>';
            html += '<div class="scan-feedback" id="qtyFeedback"></div>';
            html += '</div></div>';
            html += '<div class="bin-select-section" id="storageBinSection" style="opacity:0.5;">';
            html += '<div class="step-label">STEP 2: SCAN STORAGE BIN</div>';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="regularBinInput" class="scan-input" placeholder="Scan storage bin..." autocomplete="off" disabled>';
            html += '<button type="button" class="camera-btn" onclick="openPutawayScannerFor(\'regularbin\')" title="Scan barcode">📷</button>';
            html += '</div>';
            html += '<input type="file" id="barcodeRegularBinPutaway" accept="image/*" capture="environment" style="display:none;" onchange="processPutawayBarcode(this, \'regularbin\')">';
            html += '<div class="scan-feedback" id="regularBinFeedback"></div>';
            html += '<div class="bin-options">';
            storageBins.forEach(function(b) {
                html += '<button type="button" class="bin-option" onclick="if(!state.qtyConfirmed){alert(\'Please confirm quantity first\');return;}selectToBin(\'' + b.id + '\',\'' + escapeHtml(b.name) + '\')">' + escapeHtml(b.name) + '</button>';
            });
            if (storageBins.length === 0) html += '<div class="no-bins">No storage bins available</div>';
            html += '</div></div>';
            html += '<div class="detail-actions">';
            html += '<button type="button" class="btn-cancel" onclick="backToItem()">← Back</button>';
            html += '<button type="button" class="btn-confirm" id="addRegularBtn" onclick="addRegularTransfer()" disabled>Add to Transfer</button>';
            html += '</div>';
            html += '</div>';

            // ==================== SUMMARY OVERLAY ====================
            html += '<div class="summary-overlay" id="summaryOverlay">';
            html += '<div class="summary-panel">';
            html += '<div class="summary-header"><span class="summary-title">Transfer Summary</span><button type="button" onclick="hideSummary()" class="summary-close">×</button></div>';
            html += '<div class="summary-body" id="summaryBody"><div class="summary-empty">No items added yet</div></div>';
            html += '<div class="summary-footer">';
            html += '<button type="button" class="btn-add-more" onclick="hideSummary()">+ Add More</button>';
            html += '<button type="submit" class="btn-create-bt" id="createBtBtn" disabled>Create Bin Transfer</button>';
            html += '</div></div></div>';

            html += '</form>';

            // ==================== CAMERA SCANNER MODAL ====================
            html += '<div class="camera-modal" id="cameraModal" style="display:none;">';
            html += '<div class="camera-modal-content">';
            html += '<div class="camera-header">';
            html += '<span class="camera-title">Scan Barcode</span>';
            html += '<button type="button" class="camera-close" onclick="closeCameraScanner()">×</button>';
            html += '</div>';
            html += '<div class="camera-body">';
            html += '<video id="cameraVideo" autoplay playsinline></video>';
            html += '<div class="camera-overlay"><div class="scan-region"></div></div>';
            html += '<div class="camera-feedback" id="cameraFeedback">Point camera at barcode...</div>';
            html += '</div>';
            html += '<div class="camera-footer">';
            html += '<button type="button" class="camera-btn-option" onclick="switchToGallery()">📁 From Gallery</button>';
            html += '<button type="button" class="camera-btn-option active" onclick="switchToCamera()">📷 Live Camera</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== JAVASCRIPT ====================
            // Ensure data is valid JSON before outputting
            // Escape problematic sequences for script tags
            function safeJsonForScript(data) {
                try {
                    var json = JSON.stringify(data || []);
                    // Escape sequences that could break script tag or JS parsing
                    json = json.replace(/<\//g, '<\\/');  // Escape </ (prevents </script>)
                    json = json.replace(/<!--/g, '<\\!--'); // Escape HTML comments
                    return json;
                } catch(e) {
                    log.error('Error stringifying data for script', e);
                    return '[]';
                }
            }
            var linesJson = safeJsonForScript(lines);
            var storageBinsJson = safeJsonForScript(storageBins);
            var draftJson = safeJsonForScript(draftTransferItems);

            // Log data sizes for debugging
            log.debug('Putaway JS data', {
                linesCount: lines.length,
                linesJsonLength: linesJson.length,
                storageBinsCount: storageBins.length,
                storageBinsJsonLength: storageBinsJson.length
            });

            // Verify JSON is valid before outputting
            try {
                JSON.parse(linesJson);
                JSON.parse(storageBinsJson);
                log.debug('JSON validation passed');
            } catch(jsonErr) {
                log.error('JSON validation FAILED', {error: jsonErr.message});
                // Fall back to empty arrays if JSON is invalid
                linesJson = '[]';
                storageBinsJson = '[]';
            }

            html += '<script>';
            html += 'console.log("SCRIPT START");';
            html += 'var lines = ' + linesJson + ';';
            html += 'var storageBins = ' + storageBinsJson + ';';
            html += 'var qcId = "' + qcId + '";';
            html += 'var saveDraftUrl = "' + getSuiteletUrl('save_putaway_draft', {qc_id: qcId}) + '";';
            html += 'var draftTransferItems = ' + draftJson + ';';
            html += 'var state = { currentLineIdx: null, currentSerial: null, currentBin: null, toBinId: null, toBinName: null, transferItems: draftTransferItems.slice() };';
            html += 'console.log("Variables defined");';

            // Save draft function
            html += 'function saveDraft() {';
            html += '  var data = {qc_id: qcId, transfer_items: state.transferItems};';
            html += '  fetch(saveDraftUrl, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data)}).catch(function(e) { console.error("Save error:", e); });';
            html += '}';

            // Helper functions
            html += 'function findBin(name) {';
            html += '  var s = name.toUpperCase().trim(); if (!s) return null;';
            html += '  for (var i = 0; i < storageBins.length; i++) { if (storageBins[i].name.toUpperCase() === s) return storageBins[i]; }';
            html += '  return null;';
            html += '}';
            html += 'function showPage(p) { ["main","item","serial_bin","regular"].forEach(function(pg) { var el = document.getElementById("page_" + pg); if (el) el.style.display = pg === p ? "block" : "none"; }); }';
            html += 'function isSerialAdded(serialId, serialText) { return state.transferItems.some(function(t) { return (serialId && t.serialId === serialId) || (serialText && t.serialText === serialText); }); }';

            // Main scan
            html += 'function handleMainScan(val) {';
            html += '  var fb = document.getElementById("mainFeedback");';
            html += '  var s = val.toUpperCase().trim();';
            html += '  for (var i = 0; i < lines.length; i++) {';
            html += '    if (lines[i].itemText && lines[i].itemText.toUpperCase() === s) {';
            html += '      if (!lines[i].hasPendingTransfer) { fb.className = "scan-feedback error"; fb.textContent = "Already transferred"; return; }';
            html += '      selectLine(i); fb.textContent = ""; return;';
            html += '    }';
            html += '  }';
            html += '  fb.className = "scan-feedback error"; fb.textContent = "Not found: " + val;';
            html += '}';

            // Select line
            html += 'function selectLine(idx) {';
            html += '  var line = lines[idx]; if (!line) return;';
            html += '  state.currentLineIdx = idx;';
            html += '  var serialCount = (line.serials && line.serials.length) || 0;';
            html += '  document.getElementById("itemCard").innerHTML = "<div class=\\"detail-line\\">Line #" + line.lineNum + "</div><div class=\\"detail-item\\">" + (line.itemText || "") + "</div><div class=\\"detail-from\\">" + (serialCount > 0 ? serialCount + " serials" : "Qty: " + (line.qty || 0)) + "</div>";';
            html += '  renderLineDetail(line);';
            html += '  showPage("item");';
            html += '}';

            // Render line detail
            html += 'function renderLineDetail(line) {';
            html += '  var section = document.getElementById("itemDetailSection"); if (!section) return;';
            html += '  var lineSerials = line.serials || []; var lineFromBins = line.fromBins || [];';
            html += '  var pendingSerials = lineSerials.filter(function(s) { return !isSerialAdded(s.serialId, s.serialText); });';
            html += '  var pendingBins = lineFromBins.filter(function(b) { return b.availableQty > 0; });';
            html += '  var h = "";';
            html += '  if (pendingSerials.length > 0) {';
            html += '    h += "<div class=\\"scan-section\\"><div class=\\"scan-label\\">SCAN SERIAL</div><div class=\\"input-with-camera\\"><input type=\\"text\\" id=\\"serialScanInput\\" class=\\"scan-input\\" placeholder=\\"Scan serial...\\"><button type=\\"button\\" class=\\"camera-btn\\" onclick=\\"openPutawayScannerFor(\\x27serial\\x27)\\">📷</button></div><input type=\\"file\\" id=\\"barcodeSerialPutaway\\" accept=\\"image/*\\" capture=\\"environment\\" style=\\"display:none;\\" onchange=\\"processPutawayBarcode(this, \\x27serial\\x27)\\"><div class=\\"scan-feedback\\" id=\\"serialScanFeedback\\"></div></div>";';
            html += '    h += "<div class=\\"pending-section\\"><div class=\\"pending-header\\"><span>Pending Serials</span><span>" + pendingSerials.length + "</span></div><div class=\\"pending-list\\">";';
            html += '    pendingSerials.forEach(function(s) { var idx = line.serials.indexOf(s); h += "<div class=\\"pending-row\\" onclick=\\"selectSerial(" + idx + ")\\"><div>" + s.serialText + "</div><div>" + (s.fromBinName || "") + " →</div></div>"; });';
            html += '    h += "</div></div>";';
            html += '  } else if (pendingBins.length > 0) {';
            html += '    h += "<div class=\\"scan-section\\"><div class=\\"scan-label\\">SCAN FROM BIN</div><div class=\\"input-with-camera\\"><input type=\\"text\\" id=\\"fromBinScanInput\\" class=\\"scan-input\\" placeholder=\\"Scan from bin...\\"><button type=\\"button\\" class=\\"camera-btn\\" onclick=\\"openPutawayScannerFor(\\x27frombin\\x27)\\">📷</button></div><input type=\\"file\\" id=\\"barcodeFromBinPutaway\\" accept=\\"image/*\\" capture=\\"environment\\" style=\\"display:none;\\" onchange=\\"processPutawayBarcode(this, \\x27frombin\\x27)\\"><div class=\\"scan-feedback\\" id=\\"fromBinScanFeedback\\"></div></div>";';
            html += '    h += "<div class=\\"pending-section\\"><div class=\\"pending-header\\"><span>From Bins</span></div><div class=\\"pending-list\\">";';
            html += '    pendingBins.forEach(function(b) { var idx = line.fromBins.indexOf(b); h += "<div class=\\"pending-row\\" onclick=\\"selectFromBin(" + idx + ")\\"><div>" + (b.fromBinName || "") + "</div><div>" + b.availableQty + " units</div></div>"; });';
            html += '    h += "</div></div>";';
            html += '  } else { h = "<div class=\\"all-done\\">All done</div>"; }';
            html += '  section.innerHTML = h;';
            html += '  var serialInp = document.getElementById("serialScanInput");';
            html += '  if (serialInp) {';
            html += '    serialInp.addEventListener("keypress", function(e) {';
            html += '      if (e.key === "Enter") {';
            html += '        e.preventDefault();';
            html += '        var val = this.value.trim().toUpperCase();';
            html += '        var line = lines[state.currentLineIdx];';
            html += '        var fb = document.getElementById("serialScanFeedback");';
            html += '        for (var i = 0; i < line.serials.length; i++) {';
            html += '          if (line.serials[i].serialText && line.serials[i].serialText.toUpperCase() === val) {';
            html += '            if (isSerialAdded(line.serials[i].serialId, line.serials[i].serialText)) {';
            html += '              fb.className = "scan-feedback error"; fb.textContent = "Already added"; return;';
            html += '            }';
            html += '            selectSerial(i); this.value = ""; fb.textContent = ""; return;';
            html += '          }';
            html += '        }';
            html += '        fb.className = "scan-feedback error"; fb.textContent = "Serial not found: " + val;';
            html += '      }';
            html += '    });';
            html += '    serialInp.addEventListener("input", function(e) {';
            html += '      var inp = this;';
            html += '      if (scannerTimers["serialScanInput"]) clearTimeout(scannerTimers["serialScanInput"]);';
            html += '      scannerTimers["serialScanInput"] = setTimeout(function() {';
            html += '        var val = inp.value.trim().toUpperCase();';
            html += '        if (val.length < 2) return;';
            html += '        var line = lines[state.currentLineIdx];';
            html += '        var fb = document.getElementById("serialScanFeedback");';
            html += '        for (var i = 0; i < line.serials.length; i++) {';
            html += '          if (line.serials[i].serialText && line.serials[i].serialText.toUpperCase() === val) {';
            html += '            if (isSerialAdded(line.serials[i].serialId, line.serials[i].serialText)) {';
            html += '              fb.className = "scan-feedback error"; fb.textContent = "Already added"; return;';
            html += '            }';
            html += '            selectSerial(i); inp.value = ""; fb.textContent = ""; return;';
            html += '          }';
            html += '        }';
            html += '        fb.className = "scan-feedback error"; fb.textContent = "Serial not found: " + val;';
            html += '      }, 100);';
            html += '    });';
            html += '    serialInp.focus();';
            html += '  }';
            html += '  var fromBinInp = document.getElementById("fromBinScanInput");';
            html += '  if (fromBinInp) {';
            html += '    fromBinInp.addEventListener("keypress", function(e) {';
            html += '      if (e.key === "Enter") {';
            html += '        e.preventDefault();';
            html += '        var val = this.value.trim().toUpperCase();';
            html += '        var line = lines[state.currentLineIdx];';
            html += '        var fb = document.getElementById("fromBinScanFeedback");';
            html += '        var pendingBins = (line.fromBins || []).filter(function(b) { return b.availableQty > 0; });';
            html += '        for (var i = 0; i < pendingBins.length; i++) {';
            html += '          if (pendingBins[i].fromBinName && pendingBins[i].fromBinName.toUpperCase() === val) {';
            html += '            var idx = line.fromBins.indexOf(pendingBins[i]);';
            html += '            selectFromBin(idx); this.value = ""; fb.textContent = ""; return;';
            html += '          }';
            html += '        }';
            html += '        fb.className = "scan-feedback error"; fb.textContent = "Bin not found: " + val;';
            html += '      }';
            html += '    });';
            html += '    fromBinInp.addEventListener("input", function(e) {';
            html += '      var inp = this;';
            html += '      if (scannerTimers["fromBinScanInput"]) clearTimeout(scannerTimers["fromBinScanInput"]);';
            html += '      scannerTimers["fromBinScanInput"] = setTimeout(function() {';
            html += '        var val = inp.value.trim().toUpperCase();';
            html += '        if (val.length < 2) return;';
            html += '        var line = lines[state.currentLineIdx];';
            html += '        var fb = document.getElementById("fromBinScanFeedback");';
            html += '        var pendingBins = (line.fromBins || []).filter(function(b) { return b.availableQty > 0; });';
            html += '        for (var i = 0; i < pendingBins.length; i++) {';
            html += '          if (pendingBins[i].fromBinName && pendingBins[i].fromBinName.toUpperCase() === val) {';
            html += '            var idx = line.fromBins.indexOf(pendingBins[i]);';
            html += '            selectFromBin(idx); inp.value = ""; fb.textContent = ""; return;';
            html += '          }';
            html += '        }';
            html += '        fb.className = "scan-feedback error"; fb.textContent = "Bin not found: " + val;';
            html += '      }, 100);';
            html += '    });';
            html += '    fromBinInp.focus();';
            html += '  }';
            html += '}';

            // Serial functions
            html += 'function selectSerial(sidx) {';
            html += '  var line = lines[state.currentLineIdx]; var serial = line.serials[sidx];';
            html += '  state.currentSerial = { idx: sidx, serialId: serial.serialId, serialText: serial.serialText, fromBinId: serial.fromBinId, fromBinName: serial.fromBinName };';
            html += '  document.getElementById("serialCard").innerHTML = "<div>" + line.itemText + "</div><div>Serial: " + serial.serialText + "</div><div>From: " + (serial.fromBinName || "N/A") + "</div>";';
            html += '  document.getElementById("serialBinInput").value = ""; document.getElementById("serialBinFeedback").textContent = "";';
            html += '  showPage("serial_bin"); setTimeout(function() { document.getElementById("serialBinInput").focus(); }, 100);';
            html += '}';

            html += 'function confirmSerialBin(binId, binName) {';
            html += '  var line = lines[state.currentLineIdx]; var s = state.currentSerial;';
            html += '  state.transferItems.push({ type: "serial", itemId: line.itemId, itemText: line.itemText, qcLineId: line.qcLineId, serialId: s.serialId, serialText: s.serialText, fromBinId: s.fromBinId, fromBinName: s.fromBinName, toBinId: binId, toBinName: binName, qty: 1 });';
            html += '  showToast("Added: " + s.serialText, "success"); saveDraft(); updateUI(); backToLine();';
            html += '}';

            // Regular item functions
            html += 'function selectFromBin(bidx) {';
            html += '  var line = lines[state.currentLineIdx]; var bin = line.fromBins[bidx];';
            html += '  state.currentBin = { idx: bidx, fromBinId: bin.fromBinId, fromBinName: bin.fromBinName, availableQty: bin.availableQty };';
            html += '  state.toBinId = null; state.toBinName = null; state.qtyConfirmed = false;';
            html += '  document.getElementById("regularCard").innerHTML = "<div>" + line.itemText + "</div>";';
            html += '  document.getElementById("fromBinName").textContent = bin.fromBinName || "N/A";';
            html += '  document.getElementById("availQty").textContent = bin.availableQty;';
            html += '  document.getElementById("transferQty").value = bin.availableQty;';
            html += '  document.getElementById("transferQty").max = bin.availableQty;';
            html += '  document.getElementById("addRegularBtn").disabled = true;';
            html += '  document.getElementById("storageBinSection").style.opacity = "0.5";';
            html += '  document.getElementById("regularBinInput").disabled = true;';
            html += '  showPage("regular"); setTimeout(function() { document.getElementById("qtyScanInput").focus(); }, 100);';
            html += '}';

            html += 'function selectToBin(binId, binName) { state.toBinId = binId; state.toBinName = binName; document.getElementById("regularBinInput").value = binName; document.getElementById("regularBinFeedback").className = "scan-feedback success"; document.getElementById("regularBinFeedback").textContent = "OK: " + binName; document.getElementById("addRegularBtn").disabled = false; addRegularTransfer(); }';
            html += 'function adjustQty(d) { var inp = document.getElementById("transferQty"); inp.value = Math.max(1, Math.min(parseInt(inp.max)||1, (parseInt(inp.value)||0)+d)); }';
            html += 'function setMaxQty() { document.getElementById("transferQty").value = document.getElementById("transferQty").max; }';

            html += 'function confirmQty() {';
            html += '  var qty = parseInt(document.getElementById("transferQty").value) || 0;';
            html += '  var max = parseInt(document.getElementById("transferQty").max) || 1;';
            html += '  var fb = document.getElementById("qtyFeedback");';
            html += '  if (qty < 1 || qty > max) { fb.className = "scan-feedback error"; fb.textContent = "Invalid qty"; return; }';
            html += '  fb.className = "scan-feedback success"; fb.textContent = "Qty: " + qty;';
            html += '  state.qtyConfirmed = true;';
            html += '  document.getElementById("storageBinSection").style.opacity = "1";';
            html += '  document.getElementById("regularBinInput").disabled = false;';
            html += '  setTimeout(function() { document.getElementById("regularBinInput").focus(); }, 100);';
            html += '}';

            html += 'function addRegularTransfer() {';
            html += '  var line = lines[state.currentLineIdx]; var b = state.currentBin;';
            html += '  var qty = parseInt(document.getElementById("transferQty").value) || 0;';
            html += '  if (qty <= 0 || !state.toBinId) { showToast("Invalid", "error"); return; }';
            html += '  state.transferItems.push({ type: "regular", itemId: line.itemId, itemText: line.itemText, qcLineId: line.qcLineId, fromBinId: b.fromBinId, fromBinName: b.fromBinName, toBinId: state.toBinId, toBinName: state.toBinName, qty: qty });';
            html += '  lines[state.currentLineIdx].fromBins[b.idx].availableQty -= qty;';
            html += '  showToast("Added: " + qty + " units", "success"); saveDraft(); updateUI(); backToLine();';
            html += '}';

            // Navigation
            html += 'function backToMain() { state.currentLineIdx = null; showPage("main"); document.getElementById("mainInput").focus(); }';
            html += 'function backToLine() { state.currentSerial = null; state.currentBin = null; renderLineDetail(lines[state.currentLineIdx]); showPage("item"); }';
            html += 'function backToItem() { state.currentSerial = null; state.currentBin = null; state.toBinId = null; state.toBinName = null; showPage("item"); renderLineDetail(lines[state.currentLineIdx]); }';

            // UI update
            html += 'function updateUI() {';
            html += '  var count = state.transferItems.length;';
            html += '  document.getElementById("itemCount").textContent = count;';
            html += '  document.getElementById("createBtBtn").disabled = count === 0;';
            html += '  document.getElementById("summaryBtn").className = count > 0 ? "summary-btn active" : "summary-btn";';
            html += '  if (state.currentLineIdx !== null) renderLineDetail(lines[state.currentLineIdx]);';
            html += '}';

            // Summary
            html += 'function showSummary() { renderSummary(); document.getElementById("summaryOverlay").classList.add("open"); }';
            html += 'function hideSummary() { document.getElementById("summaryOverlay").classList.remove("open"); }';
            html += 'function renderSummary() {';
            html += '  var body = document.getElementById("summaryBody");';
            html += '  if (state.transferItems.length === 0) { body.innerHTML = "<div class=\\"summary-empty\\">No items added yet</div>"; return; }';
            html += '  var h = ""; state.transferItems.forEach(function(t, i) {';
            html += '    h += "<div class=\\"summary-row\\">";';
            html += '    h += "<div class=\\"summary-item-info\\">";';
            html += '    h += "<div class=\\"summary-item-name\\">" + t.itemText + "</div>";';
            html += '    if (t.serialText) h += "<div class=\\"summary-serial\\">SN: " + t.serialText + "</div>";';
            html += '    h += "<div class=\\"summary-bins\\">" + (t.fromBinName || "?") + " → " + (t.toBinName || "?") + "</div>";';
            html += '    h += "<div class=\\"summary-qty\\">Qty: " + t.qty + "</div>";';
            html += '    h += "</div>";';
            html += '    h += "<button type=\\"button\\" class=\\"summary-remove\\" onclick=\\"removeTransfer(" + i + ")\\">×</button>";';
            html += '    h += "</div>";';
            html += '  });';
            html += '  body.innerHTML = h;';
            html += '}';

            html += 'function removeTransfer(i) {';
            html += '  var r = state.transferItems.splice(i, 1)[0];';
            html += '  if (r.type === "regular") { for (var j = 0; j < lines.length; j++) { if (lines[j].itemId === r.itemId) { for (var k = 0; k < lines[j].fromBins.length; k++) { if (lines[j].fromBins[k].fromBinId === r.fromBinId) { lines[j].fromBins[k].availableQty += r.qty; } } } } }';
            html += '  saveDraft(); renderSummary(); updateUI();';
            html += '}';

            // Toast
            html += 'function showToast(msg, type) { var e = document.querySelector(".toast-notification"); if (e) e.remove(); var t = document.createElement("div"); t.className = "toast-notification " + (type||"info"); t.textContent = msg; document.body.appendChild(t); setTimeout(function() { t.classList.add("show"); }, 10); setTimeout(function() { t.classList.remove("show"); setTimeout(function() { t.remove(); }, 300); }, 2500); }';

            // Barcode scanner gun auto-detection
            html += 'var scannerTimers = {};';
            html += 'function setupScannerDetection(inputId, callback) {';
            html += '  var inp = document.getElementById(inputId);';
            html += '  if (!inp) return;';
            html += '  inp.addEventListener("input", function(e) {';
            html += '    var val = this.value.trim();';
            html += '    if (!val) return;';
            html += '    if (scannerTimers[inputId]) clearTimeout(scannerTimers[inputId]);';
            html += '    scannerTimers[inputId] = setTimeout(function() {';
            html += '      var currentVal = inp.value.trim();';
            html += '      if (currentVal && currentVal.length >= 2) {';
            html += '        callback(currentVal);';
            html += '        inp.value = "";';
            html += '      }';
            html += '    }, 100);';
            html += '  });';
            html += '}';

            // DOMContentLoaded
            html += 'document.addEventListener("DOMContentLoaded", function() {';
            html += '  var mainInp = document.getElementById("mainInput");';
            html += '  if (mainInp) { mainInp.addEventListener("keypress", function(e) { if (e.key === "Enter") { e.preventDefault(); handleMainScan(this.value.trim()); this.value = ""; } }); mainInp.focus(); }';
            html += '  var serialBinInp = document.getElementById("serialBinInput");';
            html += '  if (serialBinInp) { serialBinInp.addEventListener("keypress", function(e) { if (e.key === "Enter") { e.preventDefault(); var bin = findBin(this.value); var fb = document.getElementById("serialBinFeedback"); if (bin) { fb.className = "scan-feedback success"; fb.textContent = "OK: " + bin.name; confirmSerialBin(bin.id, bin.name); } else { fb.className = "scan-feedback error"; fb.textContent = "Bin not found: " + this.value; } } }); }';
            html += '  var regularBinInp = document.getElementById("regularBinInput");';
            html += '  if (regularBinInp) { regularBinInp.addEventListener("keypress", function(e) { if (e.key === "Enter") { e.preventDefault(); var fb = document.getElementById("regularBinFeedback"); if (!state.qtyConfirmed) { fb.className = "scan-feedback error"; fb.textContent = "Please confirm quantity first"; return; } var bin = findBin(this.value); if (bin) { selectToBin(bin.id, bin.name); } else { fb.className = "scan-feedback error"; fb.textContent = "Bin not found: " + this.value; } } }); }';
            html += '  var qtyScanInp = document.getElementById("qtyScanInput");';
            html += '  if (qtyScanInp) { qtyScanInp.addEventListener("keypress", function(e) { if (e.key === "Enter") { e.preventDefault(); var qty = parseInt(this.value); if (qty > 0) { document.getElementById("transferQty").value = qty; this.value = ""; confirmQty(); } } }); }';
            html += '  var putawayForm = document.getElementById("putawayForm");';
            html += '  if (putawayForm) { putawayForm.addEventListener("submit", function(e) { var btn = document.getElementById("createBtBtn"); if (btn.dataset.submitting === "true") { e.preventDefault(); return; } if (state.transferItems.length === 0) { e.preventDefault(); showToast("No items", "error"); return; } btn.disabled = true; btn.dataset.submitting = "true"; btn.textContent = "Creating..."; btn.style.opacity = "0.6"; document.getElementById("formData").innerHTML = "<input type=\\"hidden\\" name=\\"transfer_data\\" value=\\"" + encodeURIComponent(JSON.stringify(state.transferItems)) + "\\">"; }); }';
            html += '  setupScannerDetection("mainInput", function(val) { handleMainScan(val); });';
            html += '  setupScannerDetection("serialBinInput", function(val) { var bin = findBin(val); var fb = document.getElementById("serialBinFeedback"); if (bin) { fb.className = "scan-feedback success"; fb.textContent = "OK: " + bin.name; confirmSerialBin(bin.id, bin.name); } else { fb.className = "scan-feedback error"; fb.textContent = "Bin not found: " + val; } });';
            html += '  setupScannerDetection("regularBinInput", function(val) { var fb = document.getElementById("regularBinFeedback"); if (!state.qtyConfirmed) { fb.className = "scan-feedback error"; fb.textContent = "Please confirm quantity first"; return; } var bin = findBin(val); if (bin) { selectToBin(bin.id, bin.name); } else { fb.className = "scan-feedback error"; fb.textContent = "Bin not found: " + val; } });';
            html += '  setupScannerDetection("qtyScanInput", function(val) { var qty = parseInt(val); if (qty > 0) { document.getElementById("transferQty").value = qty; confirmQty(); } });';
            html += '  updateUI();';
            html += '});';

            // Live camera scanner functions for Putaway
            html += 'var cameraStream = null;';
            html += 'var scannerActive = false;';
            html += 'var currentScanType = "main";';

            html += 'function openPutawayScannerFor(type) {';
            html += '  currentScanType = type || "main";';
            html += '  document.getElementById("cameraModal").style.display = "flex";';
            html += '  startCameraStream();';
            html += '}';

            html += 'function closeCameraScanner() {';
            html += '  document.getElementById("cameraModal").style.display = "none";';
            html += '  stopCameraStream();';
            html += '}';

            html += 'function startCameraStream() {';
            html += '  var video = document.getElementById("cameraVideo");';
            html += '  var fb = document.getElementById("cameraFeedback");';
            html += '  fb.textContent = "Starting camera...";';
            html += '  fb.className = "camera-feedback";';
            html += '  navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } })';
            html += '    .then(function(stream) {';
            html += '      cameraStream = stream;';
            html += '      video.srcObject = stream;';
            html += '      video.play();';
            html += '      fb.textContent = "Point camera at barcode...";';
            html += '      scannerActive = true;';
            html += '      requestAnimationFrame(scanVideoFrame);';
            html += '    })';
            html += '    .catch(function(err) {';
            html += '      console.error("Camera error:", err);';
            html += '      fb.textContent = "Camera access denied. Use gallery instead.";';
            html += '      fb.className = "camera-feedback error";';
            html += '    });';
            html += '}';

            html += 'function stopCameraStream() {';
            html += '  scannerActive = false;';
            html += '  if (cameraStream) {';
            html += '    cameraStream.getTracks().forEach(function(track) { track.stop(); });';
            html += '    cameraStream = null;';
            html += '  }';
            html += '  var video = document.getElementById("cameraVideo");';
            html += '  if (video) video.srcObject = null;';
            html += '}';

            html += 'function scanVideoFrame() {';
            html += '  if (!scannerActive) return;';
            html += '  var video = document.getElementById("cameraVideo");';
            html += '  if (video.readyState !== video.HAVE_ENOUGH_DATA) {';
            html += '    requestAnimationFrame(scanVideoFrame);';
            html += '    return;';
            html += '  }';
            html += '  if (typeof BarcodeDetector !== "undefined") {';
            html += '    var detector = new BarcodeDetector({formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"]});';
            html += '    detector.detect(video).then(function(barcodes) {';
            html += '      if (barcodes.length > 0 && scannerActive) {';
            html += '        var code = barcodes[0].rawValue;';
            html += '        onBarcodeDetected(code);';
            html += '      } else if (scannerActive) {';
            html += '        requestAnimationFrame(scanVideoFrame);';
            html += '      }';
            html += '    }).catch(function() {';
            html += '      if (scannerActive) requestAnimationFrame(scanVideoFrame);';
            html += '    });';
            html += '  } else {';
            html += '    scanWithQuaggaLive(video);';
            html += '  }';
            html += '}';

            html += 'function scanWithQuaggaLive(video) {';
            html += '  if (typeof Quagga === "undefined") {';
            html += '    var script = document.createElement("script");';
            html += '    script.src = "https://cdnjs.cloudflare.com/ajax/libs/quagga/0.12.1/quagga.min.js";';
            html += '    script.onload = function() { doQuaggaLiveScan(video); };';
            html += '    document.head.appendChild(script);';
            html += '  } else {';
            html += '    doQuaggaLiveScan(video);';
            html += '  }';
            html += '}';

            html += 'function doQuaggaLiveScan(video) {';
            html += '  var canvas = document.createElement("canvas");';
            html += '  canvas.width = video.videoWidth || 640;';
            html += '  canvas.height = video.videoHeight || 480;';
            html += '  var ctx = canvas.getContext("2d");';
            html += '  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);';
            html += '  Quagga.decodeSingle({';
            html += '    src: canvas.toDataURL(),';
            html += '    numOfWorkers: 0,';
            html += '    decoder: { readers: ["code_128_reader", "ean_reader", "code_39_reader", "upc_reader"] },';
            html += '    locate: true';
            html += '  }, function(result) {';
            html += '    if (result && result.codeResult && scannerActive) {';
            html += '      onBarcodeDetected(result.codeResult.code);';
            html += '    } else if (scannerActive) {';
            html += '      setTimeout(function() { requestAnimationFrame(scanVideoFrame); }, 200);';
            html += '    }';
            html += '  });';
            html += '}';

            html += 'function onBarcodeDetected(code) {';
            html += '  scannerActive = false;';
            html += '  var fb = document.getElementById("cameraFeedback");';
            html += '  fb.textContent = "Found: " + code;';
            html += '  fb.className = "camera-feedback success";';
            html += '  setTimeout(function() {';
            html += '    closeCameraScanner();';
            html += '    handlePutawayScannedCode(code, currentScanType);';
            html += '  }, 500);';
            html += '}';

            html += 'function switchToGallery() {';
            html += '  closeCameraScanner();';
            html += '  var inputIds = {main: "barcodeMainInput", serial: "barcodeSerialPutaway", frombin: "barcodeFromBinPutaway", tobin: "barcodeToBinPutaway", regularbin: "barcodeRegularBinPutaway"};';
            html += '  var inp = document.getElementById(inputIds[currentScanType]);';
            html += '  if (inp) inp.click();';
            html += '}';

            html += 'function switchToCamera() {';
            html += '  startCameraStream();';
            html += '}';

            html += 'function processPutawayBarcode(input, type) {';
            html += '  if (!input.files || !input.files[0]) return;';
            html += '  var file = input.files[0];';
            html += '  var fbIds = {main: "mainFeedback", serial: "serialScanFeedback", frombin: "fromBinScanFeedback", tobin: "serialBinFeedback", regularbin: "regularBinFeedback"};';
            html += '  var fb = document.getElementById(fbIds[type]);';
            html += '  if (fb) { fb.className = "scan-feedback info"; fb.textContent = "Scanning barcode..."; }';
            html += '  var reader = new FileReader();';
            html += '  reader.onload = function(e) {';
            html += '    var img = new Image();';
            html += '    img.onload = function() { scanPutawayBarcode(img, type); };';
            html += '    img.src = e.target.result;';
            html += '  };';
            html += '  reader.readAsDataURL(file);';
            html += '  input.value = "";';
            html += '}';

            html += 'function scanPutawayBarcode(img, type) {';
            html += '  var inputIds = {main: "mainInput", serial: "serialScanInput", frombin: "fromBinScanInput", tobin: "serialBinInput", regularbin: "regularBinInput"};';
            html += '  var fbIds = {main: "mainFeedback", serial: "serialScanFeedback", frombin: "fromBinScanFeedback", tobin: "serialBinFeedback", regularbin: "regularBinFeedback"};';
            html += '  var inputId = inputIds[type];';
            html += '  var fb = document.getElementById(fbIds[type]);';
            html += '  if (typeof BarcodeDetector !== "undefined") {';
            html += '    var detector = new BarcodeDetector({formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"]});';
            html += '    detector.detect(img).then(function(barcodes) {';
            html += '      if (barcodes.length > 0) {';
            html += '        var code = barcodes[0].rawValue;';
            html += '        var inp = document.getElementById(inputId);';
            html += '        if (inp) inp.value = code;';
            html += '        if (fb) { fb.className = "scan-feedback success"; fb.textContent = "Scanned: " + code; }';
            html += '        handlePutawayScannedCode(code, type);';
            html += '      } else {';
            html += '        if (fb) { fb.className = "scan-feedback error"; fb.textContent = "No barcode found. Try again."; }';
            html += '      }';
            html += '    }).catch(function(err) {';
            html += '      console.error("Barcode error:", err);';
            html += '      fallbackPutawayBarcode(img, type);';
            html += '    });';
            html += '  } else {';
            html += '    fallbackPutawayBarcode(img, type);';
            html += '  }';
            html += '}';

            html += 'function fallbackPutawayBarcode(img, type) {';
            html += '  var fbIds = {main: "mainFeedback", serial: "serialScanFeedback", frombin: "fromBinScanFeedback", tobin: "serialBinFeedback", regularbin: "regularBinFeedback"};';
            html += '  var fb = document.getElementById(fbIds[type]);';
            html += '  if (typeof Quagga === "undefined") {';
            html += '    var script = document.createElement("script");';
            html += '    script.src = "https://cdnjs.cloudflare.com/ajax/libs/quagga/0.12.1/quagga.min.js";';
            html += '    script.onload = function() { runPutawayQuagga(img, type); };';
            html += '    script.onerror = function() { if (fb) { fb.className = "scan-feedback error"; fb.textContent = "Scanner not available. Please type manually."; } };';
            html += '    document.head.appendChild(script);';
            html += '  } else {';
            html += '    runPutawayQuagga(img, type);';
            html += '  }';
            html += '}';

            html += 'function runPutawayQuagga(img, type) {';
            html += '  var inputIds = {main: "mainInput", serial: "serialScanInput", frombin: "fromBinScanInput", tobin: "serialBinInput", regularbin: "regularBinInput"};';
            html += '  var fbIds = {main: "mainFeedback", serial: "serialScanFeedback", frombin: "fromBinScanFeedback", tobin: "serialBinFeedback", regularbin: "regularBinFeedback"};';
            html += '  var inputId = inputIds[type];';
            html += '  var fb = document.getElementById(fbIds[type]);';
            html += '  var canvas = document.createElement("canvas");';
            html += '  canvas.width = img.width;';
            html += '  canvas.height = img.height;';
            html += '  var ctx = canvas.getContext("2d");';
            html += '  ctx.drawImage(img, 0, 0);';
            html += '  Quagga.decodeSingle({';
            html += '    src: canvas.toDataURL(),';
            html += '    numOfWorkers: 0,';
            html += '    decoder: { readers: ["code_128_reader", "ean_reader", "ean_8_reader", "code_39_reader", "upc_reader", "upc_e_reader"] },';
            html += '    locate: true';
            html += '  }, function(result) {';
            html += '    if (result && result.codeResult) {';
            html += '      var code = result.codeResult.code;';
            html += '      var inp = document.getElementById(inputId);';
            html += '      if (inp) inp.value = code;';
            html += '      if (fb) { fb.className = "scan-feedback success"; fb.textContent = "Scanned: " + code; }';
            html += '      handlePutawayScannedCode(code, type);';
            html += '    } else {';
            html += '      if (fb) { fb.className = "scan-feedback error"; fb.textContent = "No barcode found. Try a clearer image."; }';
            html += '    }';
            html += '  });';
            html += '}';

            html += 'function handlePutawayScannedCode(code, type) {';
            html += '  if (type === "main") {';
            html += '    handleMainScan(code);';
            html += '  } else if (type === "serial") {';
            html += '    var line = lines[state.currentLineIdx];';
            html += '    var fb = document.getElementById("serialScanFeedback");';
            html += '    for (var i = 0; i < line.serials.length; i++) {';
            html += '      if (line.serials[i].serialText && line.serials[i].serialText.toUpperCase() === code.toUpperCase()) {';
            html += '        if (isSerialAdded(line.serials[i].serialId, line.serials[i].serialText)) {';
            html += '          fb.className = "scan-feedback error"; fb.textContent = "Already added"; return;';
            html += '        }';
            html += '        selectSerial(i); document.getElementById("serialScanInput").value = ""; return;';
            html += '      }';
            html += '    }';
            html += '    fb.className = "scan-feedback error"; fb.textContent = "Serial not found: " + code;';
            html += '  } else if (type === "frombin") {';
            html += '    var line = lines[state.currentLineIdx];';
            html += '    var fb = document.getElementById("fromBinScanFeedback");';
            html += '    var pendingBins = (line.fromBins || []).filter(function(b) { return b.availableQty > 0; });';
            html += '    for (var i = 0; i < pendingBins.length; i++) {';
            html += '      if (pendingBins[i].fromBinName && pendingBins[i].fromBinName.toUpperCase() === code.toUpperCase()) {';
            html += '        var idx = line.fromBins.indexOf(pendingBins[i]);';
            html += '        selectFromBin(idx); document.getElementById("fromBinScanInput").value = ""; return;';
            html += '      }';
            html += '    }';
            html += '    fb.className = "scan-feedback error"; fb.textContent = "Bin not found: " + code;';
            html += '  } else if (type === "tobin") {';
            html += '    var bin = findBin(code);';
            html += '    var fb = document.getElementById("serialBinFeedback");';
            html += '    if (bin) {';
            html += '      fb.className = "scan-feedback success"; fb.textContent = "OK: " + bin.name;';
            html += '      confirmSerialBin(bin.id, bin.name);';
            html += '    } else {';
            html += '      fb.className = "scan-feedback error"; fb.textContent = "Bin not found: " + code;';
            html += '    }';
            html += '  } else if (type === "regularbin") {';
            html += '    var fb = document.getElementById("regularBinFeedback");';
            html += '    if (!state.qtyConfirmed) {';
            html += '      fb.className = "scan-feedback error"; fb.textContent = "Please confirm quantity first";';
            html += '      return;';
            html += '    }';
            html += '    var bin = findBin(code);';
            html += '    if (bin) {';
            html += '      selectToBin(bin.id, bin.name);';
            html += '    } else {';
            html += '      fb.className = "scan-feedback error"; fb.textContent = "Bin not found: " + code;';
            html += '    }';
            html += '  }';
            html += '}';

            html += '</script>';

            // ==================== CSS ====================
            html += '<style>';
            html += '.putaway-topbar { position: sticky; top: 0; z-index: 100; display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: linear-gradient(135deg, #1a365d 0%, #2d4a7c 100%); color: white; }';
            html += '.putaway-info { display: flex; align-items: center; gap: 12px; }';
            html += '.putaway-stats { display: flex; gap: 12px; padding: 12px 16px; background: #f8fafc; border-bottom: 1px solid #e5e7eb; }';
            html += '.stat-item { flex: 1; text-align: center; padding: 8px; border-radius: 8px; background: white; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }';
            html += '.stat-item.pending { border-left: 3px solid #f59e0b; }';
            html += '.stat-item.completed { border-left: 3px solid #10b981; }';
            html += '.stat-item.nobin { border-left: 3px solid #ef4444; }';
            html += '.stat-item.total { border-left: 3px solid #3b82f6; }';
            html += '.stat-value { display: block; font-size: 20px; font-weight: 700; color: #1e293b; }';
            html += '.stat-label { display: block; font-size: 11px; color: #64748b; text-transform: uppercase; margin-top: 2px; }';
            html += '.back-link { color: white; text-decoration: none; font-size: 24px; padding: 4px 8px; }';
            html += '.putaway-heading { font-size: 18px; font-weight: 700; }';
            html += '.putaway-subtext { font-size: 12px; opacity: 0.8; }';
            html += '.summary-btn { display: flex; align-items: center; gap: 6px; padding: 8px 12px; background: rgba(255,255,255,0.2); border: none; border-radius: 8px; color: white; cursor: pointer; }';
            html += '.summary-btn.active { background: #f59e0b; }';
            html += '.summary-count { background: white; color: #1a365d; padding: 2px 8px; border-radius: 12px; font-weight: 700; font-size: 12px; }';
            html += '.putaway-complete { text-align: center; padding: 60px 20px; }';
            html += '.complete-icon { font-size: 64px; color: #059669; }';
            html += '.complete-title { font-size: 24px; font-weight: 700; color: #1a365d; margin: 16px 0 8px; }';
            html += '.complete-desc { color: #6b7280; margin-bottom: 24px; }';
            html += '.btn-done { display: inline-block; padding: 14px 32px; background: #1a365d; color: white; border-radius: 8px; text-decoration: none; font-weight: 600; }';
            html += '.putaway-page { padding: 16px; }';
            html += '.scan-section { background: white; border-radius: 12px; padding: 16px; margin-bottom: 16px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }';
            html += '.scan-label { font-size: 12px; font-weight: 700; color: #6b7280; text-transform: uppercase; margin-bottom: 8px; }';
            html += '.scan-input { width: 100%; padding: 14px 16px; font-size: 16px; border: 2px solid #e5e7eb; border-radius: 8px; box-sizing: border-box; }';
            html += '.scan-input:focus { border-color: #f59e0b; outline: none; }';
            html += '.input-with-camera { display: flex; gap: 10px; align-items: stretch; }';
            html += '.input-with-camera .scan-input { flex: 1; }';
            html += '.camera-btn { width: 60px; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: white; border: none; border-radius: 8px; font-size: 24px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; }';
            html += '.camera-btn:active { transform: scale(0.95); background: linear-gradient(135deg, #d97706 0%, #b45309 100%); }';
            html += '.scan-feedback { min-height: 20px; padding: 8px; border-radius: 6px; font-size: 14px; margin-top: 8px; }';
            html += '.scan-feedback.info { background: #dbeafe; color: #1d4ed8; }';
            html += '.scan-feedback.error { background: #fef2f2; color: #dc2626; }';
            html += '.scan-feedback.success { background: #f0fdf4; color: #16a34a; }';
            html += '.step-label { font-size: 13px; font-weight: 700; color: #1a365d; text-transform: uppercase; margin-bottom: 12px; padding: 8px 12px; background: #e0e7ff; border-radius: 6px; display: inline-block; }';
            html += '.qty-hint { font-size: 12px; color: #6b7280; margin-top: 8px; font-style: italic; }';
            html += '.pending-section { background: white; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }';
            html += '.pending-header { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; background: #f8fafc; border-bottom: 1px solid #e5e7eb; }';
            html += '.pending-title { font-weight: 700; color: #1a365d; }';
            html += '.pending-stats { font-size: 12px; color: #6b7280; }';
            html += '.pending-list { max-height: 400px; overflow-y: auto; }';
            html += '.pending-row { display: flex; align-items: center; padding: 14px 16px; gap: 12px; cursor: pointer; border-bottom: 1px solid #f1f5f9; transition: background 0.15s; }';
            html += '.pending-row:hover { background: #fffbeb; }';
            html += '.row-main { flex: 1; min-width: 0; }';
            html += '.row-line-num { font-size: 11px; color: #6b7280; font-weight: 500; text-transform: uppercase; margin-bottom: 2px; }';
            html += '.row-item-name { font-weight: 600; color: #1e293b; font-size: 15px; }';
            html += '.detail-line { font-size: 12px; opacity: 0.8; margin-bottom: 4px; }';
            html += '.pending-row.no-bin { background: #fef3c7; cursor: default; }';
            html += '.pending-row.no-bin:hover { background: #fef3c7; }';
            html += '.pending-row.completed { background: #f0fdf4; cursor: default; }';
            html += '.pending-row.completed:hover { background: #f0fdf4; }';
            html += '.row-warning { color: #d97706; font-size: 12px; }';
            html += '.row-success { color: #16a34a; font-size: 12px; }';
            html += '.row-status { font-size: 12px; font-weight: 600; color: #6b7280; padding: 4px 8px; background: rgba(0,0,0,0.05); border-radius: 4px; }';
            html += '.row-serial-num { font-size: 14px; color: #2563eb; font-weight: 500; }';
            html += '.row-qty-info { font-size: 13px; color: #059669; margin-top: 2px; }';
            html += '.row-right { display: flex; align-items: center; gap: 8px; }';
            html += '.row-bin { font-size: 12px; color: #f59e0b; font-weight: 500; }';
            html += '.row-arrow { color: #9ca3af; font-size: 18px; }';
            html += '.all-done { padding: 40px; text-align: center; color: #059669; font-size: 16px; }';
            html += '.detail-card { background: linear-gradient(135deg, #1a365d 0%, #2d4a7c 100%); color: white; padding: 20px; border-radius: 12px; margin-bottom: 16px; }';
            html += '.detail-item { font-size: 18px; font-weight: 700; }';
            html += '.detail-serial { font-size: 14px; opacity: 0.9; margin-top: 4px; }';
            html += '.detail-from { font-size: 13px; opacity: 0.7; margin-top: 8px; }';
            html += '.item-detail-section { margin-bottom: 16px; }';
            html += '.qty-select-section { background: white; border-radius: 12px; padding: 16px; margin-bottom: 16px; }';
            html += '.from-info { display: flex; flex-wrap: wrap; gap: 8px 16px; padding: 12px; background: #fef3c7; border-radius: 8px; margin-bottom: 16px; }';
            html += '.from-label, .avail-label { font-size: 12px; color: #92400e; }';
            html += '.from-bin, .avail-qty { font-weight: 700; color: #92400e; }';
            html += '.qty-label { font-size: 14px; font-weight: 600; color: #374151; display: block; margin-bottom: 8px; }';
            html += '.qty-or-divider { display: flex; align-items: center; margin: 12px 0; color: #9ca3af; font-size: 12px; }';
            html += '.qty-or-divider::before, .qty-or-divider::after { content: ""; flex: 1; height: 1px; background: #e5e7eb; }';
            html += '.qty-or-divider span { padding: 0 12px; }';
            html += '.qty-stepper { display: flex; align-items: center; gap: 8px; }';
            html += '.stepper-btn { width: 48px; height: 48px; font-size: 24px; border: 2px solid #e5e7eb; background: white; border-radius: 8px; cursor: pointer; }';
            html += '.stepper-input { width: 80px; height: 48px; text-align: center; font-size: 20px; font-weight: 700; border: 2px solid #e5e7eb; border-radius: 8px; }';
            html += '.stepper-max { padding: 12px 16px; background: #f59e0b; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; }';
            html += '.stepper-confirm { width: 48px; height: 48px; background: #10b981; color: white; border: none; border-radius: 8px; font-size: 20px; cursor: pointer; margin-left: auto; }';
            html += '.stepper-confirm:hover { background: #059669; }';
            html += '.bin-select-section { background: white; border-radius: 12px; padding: 16px; margin-bottom: 16px; transition: opacity 0.3s; }';
            html += '.bin-label { font-size: 12px; font-weight: 700; color: #6b7280; text-transform: uppercase; margin-bottom: 8px; }';
            html += '.bin-options { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 12px; max-height: 180px; overflow-y: auto; }';
            html += '.bin-option { padding: 12px 8px; background: white; border: 2px solid #e5e7eb; border-radius: 8px; font-family: monospace; font-weight: 700; font-size: 13px; color: #374151; cursor: pointer; text-align: center; }';
            html += '.bin-option:hover { border-color: #f59e0b; background: #fffbeb; }';
            html += '.no-bins { grid-column: 1/-1; text-align: center; padding: 20px; color: #9ca3af; }';
            html += '.detail-actions { display: flex; gap: 12px; margin-top: 16px; }';
            html += '.btn-cancel { flex: 1; padding: 16px; background: #f3f4f6; border: none; border-radius: 8px; font-size: 16px; cursor: pointer; }';
            html += '.btn-confirm { flex: 2; padding: 16px; background: #059669; color: white; border: none; border-radius: 8px; font-size: 16px; font-weight: 600; cursor: pointer; }';
            html += '.btn-confirm:disabled { background: #9ca3af; }';
            html += '.summary-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); z-index: 1000; display: flex; align-items: flex-end; opacity: 0; visibility: hidden; transition: all 0.3s; }';
            html += '.summary-overlay.open { opacity: 1; visibility: visible; }';
            html += '.summary-panel { background: white; width: 100%; max-height: 85vh; border-radius: 20px 20px 0 0; display: flex; flex-direction: column; transform: translateY(100%); transition: transform 0.3s; }';
            html += '.summary-overlay.open .summary-panel { transform: translateY(0); }';
            html += '.summary-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid #e5e7eb; }';
            html += '.summary-title { font-size: 18px; font-weight: 700; color: #1a365d; }';
            html += '.summary-close { background: none; border: none; font-size: 28px; color: #6b7280; cursor: pointer; }';
            html += '.summary-body { flex: 1; overflow-y: auto; padding: 16px; }';
            html += '.summary-empty { text-align: center; padding: 40px; color: #9ca3af; }';
            html += '.summary-row { display: flex; align-items: center; padding: 12px; background: #f8fafc; border-radius: 8px; margin-bottom: 8px; gap: 12px; }';
            html += '.summary-item-info { flex: 1; }';
            html += '.summary-item-name { font-weight: 600; color: #1a365d; }';
            html += '.summary-serial { font-size: 12px; color: #2563eb; margin-top: 2px; }';
            html += '.summary-bins { font-size: 12px; color: #6b7280; margin-top: 4px; }';
            html += '.summary-qty { font-size: 12px; color: #059669; font-weight: 600; margin-top: 2px; }';
            html += '.summary-remove { width: 36px; height: 36px; background: #fee2e2; border: none; border-radius: 50%; color: #dc2626; font-size: 20px; cursor: pointer; }';
            html += '.summary-footer { display: flex; gap: 12px; padding: 16px; border-top: 1px solid #e5e7eb; }';
            html += '.btn-add-more { flex: 1; padding: 16px; background: #f3f4f6; border: none; border-radius: 8px; font-size: 16px; cursor: pointer; }';
            html += '.btn-create-bt { flex: 2; padding: 16px; background: #059669; color: white; border: none; border-radius: 8px; font-size: 16px; font-weight: 600; cursor: pointer; }';
            html += '.btn-create-bt:disabled { background: #9ca3af; }';
            html += '.toast-notification { position: fixed; bottom: 80px; left: 50%; transform: translateX(-50%) translateY(20px); padding: 12px 24px; border-radius: 8px; font-size: 14px; font-weight: 500; z-index: 2000; opacity: 0; transition: all 0.3s; }';
            html += '.toast-notification.show { opacity: 1; transform: translateX(-50%) translateY(0); }';
            html += '.toast-notification.success { background: #059669; color: white; }';
            html += '.toast-notification.error { background: #dc2626; color: white; }';
            html += '.toast-notification.info { background: #1a365d; color: white; }';
            html += '</style>';

            html += getFooter();
            response.write(html);
        }

        function processBulkPutaway(request, response) {
            var params = request.parameters;
            var qcId = params.qc_id;
            var locationId = params.location_id;
            var lineCount = parseInt(params.line_count) || 0;

            // Get IR ID from QC Header to look up source bins
            var irId = null;
            try {
                var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
                irId = qcHeader.getValue('custrecord_qch_item_receipt');
            } catch(e) {
                log.error('Error loading QC Header', e);
            }

            // Build item-to-inventory mapping from Item Receipt (bins, serials, lots)
            var itemInventoryMap = {}; // {itemId: [{serial, lot, bin, qty}, ...]}
            if (irId) {
                try {
                    var irRec = record.load({type: record.Type.ITEM_RECEIPT, id: irId});
                    // Get location from IR (this is where bins are valid)
                    var irLocation = irRec.getValue('location');
                    if (!irLocation) {
                        irLocation = irRec.getSublistValue({sublistId: 'item', fieldId: 'location', line: 0});
                    }
                    if (irLocation) {
                        locationId = irLocation; // Use IR location for bin transfer
                    }

                    var irLineCount = irRec.getLineCount({sublistId: 'item'});
                    for (var li = 0; li < irLineCount; li++) {
                        var lineItemId = irRec.getSublistValue({sublistId: 'item', fieldId: 'item', line: li});
                        if (!itemInventoryMap[lineItemId]) {
                            itemInventoryMap[lineItemId] = [];
                        }
                        try {
                            var invDetail = irRec.getSublistSubrecord({
                                sublistId: 'item',
                                fieldId: 'inventorydetail',
                                line: li
                            });
                            if (invDetail) {
                                var assignCount = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                                for (var ai = 0; ai < assignCount; ai++) {
                                    var binId = invDetail.getSublistValue({
                                        sublistId: 'inventoryassignment',
                                        fieldId: 'binnumber',
                                        line: ai
                                    });
                                    // Get serial/lot text from receipt
                                    var serialText = invDetail.getSublistText({
                                        sublistId: 'inventoryassignment',
                                        fieldId: 'receiptinventorynumber',
                                        line: ai
                                    });
                                    // Also try to get issueinventorynumber if available
                                    var serialId = invDetail.getSublistValue({
                                        sublistId: 'inventoryassignment',
                                        fieldId: 'issueinventorynumber',
                                        line: ai
                                    });
                                    var assignQty = invDetail.getSublistValue({
                                        sublistId: 'inventoryassignment',
                                        fieldId: 'quantity',
                                        line: ai
                                    });
                                    itemInventoryMap[lineItemId].push({
                                        bin: binId,
                                        serialId: serialId, // Internal ID for issueinventorynumber
                                        serialText: serialText, // Text value for lookup if needed
                                        qty: assignQty || 1
                                    });
                                }
                            }
                        } catch(e) {
                            // Item may not have inventory detail
                        }
                    }
                } catch(e) {
                    log.error('Error loading IR for inventory mapping', e);
                }
            }
            log.debug('Item inventory mapping', {itemInventoryMap: JSON.stringify(itemInventoryMap), locationId: locationId});

            // Collect all valid lines first
            var validLines = [];
            var errorCount = 0;

            log.debug('Processing put-away lines', {lineCount: lineCount, locationId: locationId});

            for (var i = 0; i < lineCount; i++) {
                var qcLineId = params['line_' + i + '_id'];
                var itemId = params['line_' + i + '_item'];
                var quantity = parseFloat(params['line_' + i + '_qty']) || 0;
                var toBin = params['line_' + i + '_to_bin'];

                log.debug('Line ' + i + ' params', {
                    qcLineId: qcLineId,
                    itemId: itemId,
                    quantity: quantity,
                    toBin: toBin,
                    toBinType: typeof toBin
                });

                if (!toBin) {
                    log.debug('No storage bin selected for line ' + i);
                    errorCount++;
                    continue;
                }

                // Get inventory details for this item (serials, bins, etc.)
                var invDetails = itemInventoryMap[itemId] || [];
                if (invDetails.length === 0) {
                    log.debug('No inventory details found for item', {itemId: itemId});
                    errorCount++;
                    continue;
                }

                // Add a line for each serial/inventory assignment
                for (var inv = 0; inv < invDetails.length; inv++) {
                    validLines.push({
                        qcLineId: qcLineId,
                        itemId: itemId,
                        quantity: invDetails[inv].qty || 1,
                        fromBin: invDetails[inv].bin,
                        toBin: toBin,
                        serialId: invDetails[inv].serialId, // Internal ID
                        serialText: invDetails[inv].serialText // Text for lookup
                    });
                }
            }

            log.debug('Valid lines collected', {count: validLines.length, lines: JSON.stringify(validLines)});

            var successCount = 0;

            // Create ONE Bin Transfer with ALL items as lines (much more efficient)
            if (validLines.length > 0) {
                try {
                    var binTransfer = record.create({
                        type: record.Type.BIN_TRANSFER,
                        isDynamic: true
                    });

                    binTransfer.setValue({fieldId: 'location', value: locationId});
                    binTransfer.setValue({fieldId: 'memo', value: 'WMS Put-Away from QC-' + qcId});

                    // Add each item as a line in the same bin transfer
                    for (var j = 0; j < validLines.length; j++) {
                        var line = validLines[j];

                        log.debug('Adding bin transfer line ' + j, {
                            itemId: line.itemId,
                            quantity: line.quantity,
                            fromBin: line.fromBin,
                            toBin: line.toBin,
                            serialId: line.serialId,
                            serialText: line.serialText
                        });

                        try {
                            binTransfer.selectNewLine({sublistId: 'inventory'});
                            binTransfer.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: line.itemId});
                            binTransfer.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'quantity', value: line.quantity});

                            // For serialized/lot items, look up the ID if needed
                            var serialIdToUse = line.serialId;
                            if (!serialIdToUse && line.serialText) {
                                try {
                                    search.create({
                                        type: 'inventorynumber',
                                        filters: [
                                            ['inventorynumber', 'is', line.serialText],
                                            'AND',
                                            ['item', 'anyof', line.itemId]
                                        ],
                                        columns: ['internalid']
                                    }).run().each(function(r) {
                                        serialIdToUse = r.id;
                                        return false;
                                    });
                                } catch(e) {
                                    log.debug('Could not lookup serial', {text: line.serialText, error: e.message});
                                }
                            }

                            if (serialIdToUse) {
                                // SERIALIZED ITEMS - use inventory detail
                                var invDetail = binTransfer.getCurrentSublistSubrecord({
                                    sublistId: 'inventory',
                                    fieldId: 'inventorydetail'
                                });
                                invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', value: serialIdToUse});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: line.quantity});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'tobinnumber', value: parseInt(line.toBin)});
                                invDetail.commitLine({sublistId: 'inventoryassignment'});
                                log.debug('Set serialized item', {serialId: serialIdToUse, toBin: line.toBin});
                            } else {
                                // NON-SERIALIZED ITEMS - use inventory detail
                                var invDetail2 = binTransfer.getCurrentSublistSubrecord({
                                    sublistId: 'inventory',
                                    fieldId: 'inventorydetail'
                                });
                                invDetail2.selectNewLine({sublistId: 'inventoryassignment'});

                                // Try setting quantity FIRST, then bins
                                invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: line.quantity});
                                log.debug('Set quantity first', {quantity: line.quantity});

                                // Now try binnumber
                                invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: line.fromBin});
                                log.debug('Set from bin', {fromBin: line.fromBin});

                                invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'tobinnumber', value: line.toBin});
                                log.debug('Set to bin', {toBin: line.toBin});

                                invDetail2.commitLine({sublistId: 'inventoryassignment'});
                            }

                            binTransfer.commitLine({sublistId: 'inventory'});
                        } catch(lineErr) {
                            log.error('Error adding bin transfer line ' + j, {
                                error: lineErr.message,
                                itemId: line.itemId,
                                fromBin: line.fromBin,
                                toBin: line.toBin,
                                serialId: line.serialId
                            });
                            throw lineErr; // Re-throw to be caught by outer try-catch
                        }
                    }

                    // Save ONE bin transfer with all lines
                    var binTransferId = binTransfer.save({ignoreMandatoryFields: true});
                    log.debug('Bin Transfer created', {id: binTransferId, lineCount: validLines.length});

                    // Now update all QC Lines to mark bin transfer done
                    // Process in batches of 50 to stay within governance limits
                    var BATCH_SIZE = 50;
                    for (var k = 0; k < validLines.length; k++) {
                        try {
                            record.submitFields({
                                type: 'customrecord_qc_line',
                                id: validLines[k].qcLineId,
                                values: {
                                    'custrecord_bin_tranfer': true
                                }
                            });
                            successCount++;
                        } catch(e) {
                            log.debug('Could not update bin transfer flag', {qcLineId: validLines[k].qcLineId, error: e.message});
                        }

                        // Check governance and break if needed (will continue on next request)
                        if (k > 0 && k % BATCH_SIZE === 0) {
                            var remainingGov = runtime.getCurrentScript().getRemainingUsage();
                            if (remainingGov < 100) {
                                log.debug('Low governance, breaking batch', {remaining: remainingGov, processed: k});
                                break;
                            }
                        }
                    }
                } catch(e) {
                    log.error('Error creating bin transfer', {error: e.message, stack: e.stack});
                    response.write('<script>alert("Error creating bin transfer: ' + e.message.replace(/'/g, "\\'") + '"); window.location.href="' + getSuiteletUrl('putaway', {qc_id: qcId}) + '";</script>');
                    return;
                }
            }

            // Check if there are more items to process
            var remainingCount = 0;
            try {
                search.create({
                    type: 'customrecord_qc_line',
                    filters: [
                        ['custrecord_qcl_parent', 'anyof', qcId],
                        'AND',
                        ['custrecord_qcl_line_result', 'anyof', '1'],
                        'AND',
                        ['custrecord_bin_tranfer', 'is', 'F']
                    ],
                    columns: ['internalid']
                }).run().each(function(r) {
                    remainingCount++;
                    return true;
                });
            } catch(e) {}

            // Redirect based on status
            if (errorCount > 0 && successCount === 0) {
                response.write('<script>alert("Error creating bin transfers. Check script logs for details."); window.location.href="' + getSuiteletUrl('putaway', {qc_id: qcId}) + '";</script>');
            } else if (remainingCount > 0) {
                response.write('<script>alert("Processed ' + successCount + ' items. ' + remainingCount + ' items remaining (QC flag update pending). Continuing..."); window.location.href="' + getSuiteletUrl('putaway', {qc_id: qcId}) + '";</script>');
            } else {
                response.write('<script>window.location.href="' + getSuiteletUrl('putaway_complete', {qc_id: qcId}) + '";</script>');
            }
        }

        // New scanner-based put-away processing
        function processPutawayScanner(request, response) {
            var params = request.parameters;
            var qcId = params.qc_id;
            var irId = params.ir_id;
            var locationId = params.location_id;

            log.debug('processPutawayScanner called', {qcId: qcId, irId: irId, locationId: locationId});

            // Parse transfer data (URL encoded)
            var transferData = [];
            try {
                var rawData = params.transfer_data || '[]';
                // Decode URL encoding
                var decodedData = decodeURIComponent(rawData);
                log.debug('Transfer data decoded', {raw: rawData.substring(0, 100), decoded: decodedData.substring(0, 200)});
                transferData = JSON.parse(decodedData);
            } catch(e) {
                log.error('Error parsing transfer data', {error: e.message, raw: params.transfer_data});
                response.write('<script>alert("Error parsing data: ' + e.message.replace(/'/g, "\\'") + '"); window.history.back();</script>');
                return;
            }

            if (transferData.length === 0) {
                response.write('<script>alert("No items to transfer"); window.history.back();</script>');
                return;
            }

            log.debug('Processing scanner put-away', {qcId: qcId, irId: irId, itemCount: transferData.length, items: JSON.stringify(transferData)});

            var binTransferIds = [];
            var createdBtInfo = [];

            // Create ONE bin transfer with all items (serial and regular can be on different lines)
            try {
                // Group all items by itemId and type
                var itemGroups = {};
                transferData.forEach(function(item) {
                    var key = item.itemId + '_' + item.type;
                    if (!itemGroups[key]) {
                        itemGroups[key] = {
                            itemId: item.itemId,
                            type: item.type,
                            items: []
                        };
                    }
                    itemGroups[key].items.push(item);
                });

                log.debug('Grouped items for bin transfer', {groupCount: Object.keys(itemGroups).length, groups: JSON.stringify(itemGroups)});

                var bt = record.create({type: record.Type.BIN_TRANSFER, isDynamic: true});
                bt.setValue({fieldId: 'location', value: parseInt(locationId)});
                bt.setValue({fieldId: 'memo', value: 'WMS Put-Away QC-' + qcId});

                var totalSerials = 0;
                var totalRegular = 0;

                // Process each item group as a separate inventory line
                Object.keys(itemGroups).forEach(function(key) {
                    var group = itemGroups[key];
                    var itemId = group.itemId;
                    var isSerial = group.type === 'serial';

                    if (isSerial) {
                        // Serial items - one line with multiple serial assignments
                        var serialCount = group.items.length;
                        totalSerials += serialCount;

                        log.debug('Adding serial item line', {itemId: itemId, serialCount: serialCount});

                        bt.selectNewLine({sublistId: 'inventory'});
                        bt.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: parseInt(itemId)});
                        bt.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'quantity', value: serialCount});

                        var invDetail = bt.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});

                        group.items.forEach(function(sItem) {
                            log.debug('Adding serial assignment', {serialId: sItem.serialId, serialText: sItem.serialText, toBin: sItem.toBinId});
                            invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                            invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', value: parseInt(sItem.serialId)});
                            invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: 1});
                            invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'tobinnumber', value: parseInt(sItem.toBinId)});
                            invDetail.commitLine({sublistId: 'inventoryassignment'});
                        });

                        bt.commitLine({sublistId: 'inventory'});
                    } else {
                        // Regular items - one line with bin assignments
                        var totalQty = group.items.reduce(function(sum, t) { return sum + (parseFloat(t.qty) || 0); }, 0);
                        totalRegular += totalQty;

                        log.debug('Adding regular item line', {itemId: itemId, totalQty: totalQty});

                        bt.selectNewLine({sublistId: 'inventory'});
                        bt.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: parseInt(itemId)});
                        bt.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'quantity', value: totalQty});

                        var invDetail2 = bt.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});

                        group.items.forEach(function(rItem) {
                            log.debug('Adding bin assignment', {fromBin: rItem.fromBinId, toBin: rItem.toBinId, qty: rItem.qty});
                            invDetail2.selectNewLine({sublistId: 'inventoryassignment'});
                            invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: parseFloat(rItem.qty)});
                            invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: parseInt(rItem.fromBinId)});
                            invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'tobinnumber', value: parseInt(rItem.toBinId)});
                            invDetail2.commitLine({sublistId: 'inventoryassignment'});
                        });

                        bt.commitLine({sublistId: 'inventory'});
                    }
                });

                var btId = bt.save({ignoreMandatoryFields: true});
                binTransferIds.push(String(btId));
                createdBtInfo.push({type: 'mixed', id: btId, count: transferData.length, serials: totalSerials, regular: totalRegular});
                log.debug('Created bin transfer', {id: btId, totalItems: transferData.length, serials: totalSerials, regular: totalRegular});

            } catch(e) {
                log.error('Error creating bin transfer', {error: e.message, stack: e.stack});
                response.write('<script>alert("Error creating bin transfer: ' + e.message.replace(/'/g, "\\'") + '"); window.history.back();</script>');
                return;
            }

            // Update IR with bin transfer IDs using record.load/setValue (more reliable for multiselect)
            var irUpdateSuccess = false;
            log.audit('STARTING IR UPDATE', {binTransferIds: binTransferIds, irId: irId});

            if (binTransferIds.length > 0 && irId) {
                try {
                    // Load the Item Receipt record
                    log.audit('Loading IR record', {irId: irId});
                    var irRec = record.load({
                        type: record.Type.ITEM_RECEIPT,
                        id: irId,
                        isDynamic: false
                    });
                    log.audit('IR record loaded successfully', {irId: irId});

                    // Get existing bin transfer IDs
                    var existingBtList = irRec.getValue('custbody_bin_trnasfer_list') || [];
                    log.audit('Existing custbody_bin_trnasfer_list value', {value: existingBtList, type: typeof existingBtList});
                    if (!Array.isArray(existingBtList)) {
                        existingBtList = existingBtList ? [existingBtList] : [];
                    }
                    // Convert to strings for consistency
                    existingBtList = existingBtList.map(function(id) { return String(id); });

                    log.debug('Existing bin transfers on IR', {irId: irId, existing: existingBtList});

                    // Combine existing and new (avoid duplicates)
                    var combinedBtList = existingBtList.slice();
                    binTransferIds.forEach(function(btId) {
                        var btIdStr = String(btId);
                        if (combinedBtList.indexOf(btIdStr) === -1) {
                            combinedBtList.push(btIdStr);
                        }
                    });

                    log.debug('Updating IR bin transfer list', {
                        irId: irId,
                        existing: existingBtList,
                        new: binTransferIds,
                        combined: combinedBtList
                    });

                    // Set the combined list
                    log.audit('SETTING custbody_bin_trnasfer_list', {fieldId: 'custbody_bin_trnasfer_list', value: combinedBtList});
                    irRec.setValue({
                        fieldId: 'custbody_bin_trnasfer_list',
                        value: combinedBtList
                    });

                    // Save the record
                    log.audit('SAVING IR record...');
                    var savedIrId = irRec.save({
                        ignoreMandatoryFields: true,
                        enableSourcing: false
                    });

                    log.audit('IR RECORD SAVED', {savedIrId: savedIrId, binTransferIds: combinedBtList});

                    // Verify the update by re-reading the field
                    try {
                        var verifyRec = record.load({type: record.Type.ITEM_RECEIPT, id: irId});
                        var verifyValue = verifyRec.getValue('custbody_bin_trnasfer_list');
                        log.audit('VERIFIED IR bin transfer list after save', {
                            irId: irId,
                            savedValue: verifyValue,
                            expectedCount: combinedBtList.length,
                            actualCount: Array.isArray(verifyValue) ? verifyValue.length : (verifyValue ? 1 : 0)
                        });
                    } catch(verifyErr) {
                        log.error('Could not verify IR update', verifyErr.message);
                    }

                    log.audit('Successfully updated IR with bin transfers', {irId: irId, binTransferIds: binTransferIds, totalCount: combinedBtList.length});
                    irUpdateSuccess = true;
                } catch(e) {
                    log.error('Error updating IR bin transfer list', {error: e.message, stack: e.stack, irId: irId, binTransferIds: binTransferIds});
                    // Continue anyway - bin transfer was created successfully
                }
            }

            // Check if more lines remain
            var pendingLines = getPendingPutawayItems(irId, qcId);
            var remainingCount = pendingLines.lines.reduce(function(total, line) {
                return total + line.serials.length + line.fromBins.reduce(function(s, b) { return s + b.availableQty; }, 0);
            }, 0);

            log.audit('Bin Put-Away Complete', {
                binTransferIds: binTransferIds,
                irUpdateSuccess: irUpdateSuccess,
                remainingCount: remainingCount,
                irId: irId,
                qcId: qcId
            });

            // Clear the putaway draft since we successfully created the bin transfer
            clearPutawayDraft(qcId);

            // Render success page
            var html = getHeader('Bin Transfer Created', null, true);
            html += '<div class="success-page">';
            html += '<div class="success-icon">✓</div>';
            html += '<h1>Bin Transfer Created</h1>';
            html += '<div class="success-details">';

            // Show created bin transfer
            if (createdBtInfo.length > 0) {
                var bt = createdBtInfo[0];
                html += '<div class="success-number">BT-' + bt.id + '</div>';
                html += '<div class="success-info">';
                html += '<p><strong>' + bt.count + '</strong> item(s) transferred</p>';
                if (bt.serials > 0) {
                    html += '<p>' + bt.serials + ' serialized</p>';
                }
                if (bt.regular > 0) {
                    html += '<p>' + bt.regular + ' regular units</p>';
                }
                html += '</div>';
            }

            // Show IR link status
            if (irUpdateSuccess) {
                html += '<div class="success-badge success">✓ Linked to IR-' + irId + '</div>';
            } else {
                html += '<div class="success-badge warning">⚠ IR link needs manual update</div>';
            }

            html += '</div>';

            // Next actions
            html += '<div class="next-actions">';
            html += '<p class="next-label">What would you like to do next?</p>';

            if (remainingCount > 0) {
                html += '<a href="' + getSuiteletUrl('putaway', {qc_id: qcId}) + '" class="btn btn-warning btn-block btn-lg">Continue Put-Away (' + remainingCount + ' remaining)</a>';
            }
            html += '<a href="' + getSuiteletUrl('qc_view', {qc_id: qcId}) + '" class="btn btn-primary btn-block">Back to QC Report</a>';
            html += '<a href="' + getSuiteletUrl('quality') + '" class="btn btn-secondary btn-block">Quality List</a>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-secondary btn-block">Back to Home</a>';
            html += '</div>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // Save putaway draft action
        function savePutawayDraftAction(request, response) {
            try {
                var body = request.body;
                var data = body ? JSON.parse(body) : {};
                // Get qc_id from body first, fallback to URL parameters
                var qcId = data.qc_id || request.parameters.qc_id;
                var transferItems = data.transfer_items || [];

                if (!qcId) {
                    throw new Error('Missing qc_id');
                }

                log.debug('Saving putaway draft', {qcId: qcId, itemCount: transferItems.length});
                savePutawayDraft(qcId, {transferItems: transferItems, lastUpdated: new Date().toISOString()});

                response.setHeader({name: 'Content-Type', value: 'application/json'});
                response.write(JSON.stringify({success: true, itemCount: transferItems.length}));
            } catch(e) {
                log.error('Error saving putaway draft', {error: e.message, body: request.body, params: JSON.stringify(request.parameters)});
                response.setHeader({name: 'Content-Type', value: 'application/json'});
                response.write(JSON.stringify({success: false, error: e.message}));
            }
        }

        function renderPutawayLine(response, qcId, lineIndex) {
            var qcHeader = record.load({type: 'customrecord_qc_header', id: qcId});
            var irId = qcHeader.getValue('custrecord_qch_item_receipt');

            // Get the specific line
            var putawayLines = [];
            try {
                search.create({
                    type: 'customrecord_qc_line',
                    filters: [
                        ['custrecord_qcl_parent', 'anyof', qcId],
                        'AND',
                        ['custrecord_qcl_line_result', 'anyof', '1'], // Pass
                        'AND',
                        ['custrecord_bin_tranfer', 'is', 'F'] // Not yet transferred
                    ],
                    columns: [
                        search.createColumn({name: 'custrecord_qcl_line_number', sort: search.Sort.ASC}),
                        'custrecord_qcl_item',
                        'custrecord_qcl_item_description',
                        'custrecord_qcl_quantity'
                    ]
                }).run().each(function(r) {
                    putawayLines.push({
                        id: r.id,
                        lineNum: r.getValue('custrecord_qcl_line_number'),
                        item: r.getValue('custrecord_qcl_item'),
                        itemText: r.getText('custrecord_qcl_item') || r.getValue('custrecord_qcl_item_description'),
                        quantity: r.getValue('custrecord_qcl_quantity')
                    });
                    return true;
                });
            } catch(e) {}

            if (lineIndex > putawayLines.length) {
                response.write('<script>window.location.href="' + getSuiteletUrl('putaway', {qc_id: qcId}) + '";</script>');
                return;
            }

            var line = putawayLines[lineIndex - 1];
            var totalLines = putawayLines.length;

            // Get IR location for storage bins
            var locationId = null;
            try {
                var irRec = record.load({type: record.Type.ITEM_RECEIPT, id: irId});
                locationId = irRec.getValue('location');
                // If no header location, try to get from first line
                if (!locationId) {
                    var lineCount = irRec.getLineCount({sublistId: 'item'});
                    for (var li = 0; li < lineCount; li++) {
                        locationId = irRec.getSublistValue({sublistId: 'item', fieldId: 'location', line: li});
                        if (locationId) break;
                    }
                }
            } catch(e) {
                log.error('Error loading IR for location in putaway line', e);
            }

            // Fallback: Try to get location from session
            if (!locationId) {
                var locSession = getSession('receiving_location');
                if (locSession && locSession.id) {
                    locationId = locSession.id;
                }
            }

            // Get storage bins (type 3)
            var storageBins = getBinsByType(locationId, '3');

            var html = getHeader('Put-Away ' + lineIndex + '/' + totalLines, null, true);

            // Progress
            html += '<div class="qc-progress-header">';
            html += '<div class="qc-info">';
            html += '<span class="qc-name">Put-Away Item</span>';
            html += '<span class="qc-ir">QC-' + qcId + '</span>';
            html += '</div>';
            html += '<div class="qc-step">';
            html += '<span class="step-current">' + lineIndex + '</span>';
            html += '<span class="step-divider">/</span>';
            html += '<span class="step-total">' + totalLines + '</span>';
            html += '</div>';
            html += '</div>';

            // Item Card
            html += '<div class="item-card">';
            html += '<div class="item-name">' + line.itemText + '</div>';
            html += '<div class="item-qty">Quantity: ' + line.quantity + '</div>';
            html += '</div>';

            // Storage bin selection
            html += '<form method="POST" action="' + getSuiteletUrl('putaway_line') + '">';
            html += '<input type="hidden" name="qc_id" value="' + qcId + '">';
            html += '<input type="hidden" name="qc_line_id" value="' + line.id + '">';
            html += '<input type="hidden" name="line_index" value="' + lineIndex + '">';
            html += '<input type="hidden" name="total_lines" value="' + totalLines + '">';
            html += '<input type="hidden" name="item_id" value="' + line.item + '">';
            html += '<input type="hidden" name="quantity" value="' + line.quantity + '">';
            html += '<input type="hidden" name="location_id" value="' + locationId + '">';
            html += '<input type="hidden" name="ir_id" value="' + irId + '">';

            html += '<div class="storage-bin-section">';
            html += '<label>📦 Storage Bin</label>';
            if (storageBins.length > 0) {
                html += '<div class="bin-combo-wrapper">';
                html += '<input type="text" id="storageBinInput" class="bin-scan-input" placeholder="Scan or select storage bin..." onkeypress="handleBinScan(event)" onblur="validateBin()" onfocus="showBinDropdown()">';
                html += '<button type="button" class="bin-dropdown-btn" onclick="toggleDropdown()">▼</button>';
                html += '<div class="bin-dropdown-list" id="binDropdown"></div>';
                html += '<input type="hidden" name="to_bin" id="storageBinId" value="" required>';
                html += '</div>';
            } else {
                html += '<div class="no-bins-warning">No storage bins available for this location (Location: ' + locationId + ')</div>';
            }
            html += '</div>';

            // Add JavaScript for scannable bins
            html += '<script>';
            html += 'var storageBins = ' + JSON.stringify(storageBins) + ';';
            html += 'function findBinByName(binName) {';
            html += '  if (!binName) return null;';
            html += '  var searchName = binName.trim().toUpperCase();';
            html += '  for (var i = 0; i < storageBins.length; i++) {';
            html += '    if (storageBins[i].name.toUpperCase() === searchName) return storageBins[i];';
            html += '  }';
            html += '  return null;';
            html += '}';
            html += 'function handleBinScan(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); validateBin(); }';
            html += '}';
            html += 'function validateBin() {';
            html += '  var input = document.getElementById("storageBinInput");';
            html += '  var bin = findBinByName(input.value.trim());';
            html += '  var idField = document.getElementById("storageBinId");';
            html += '  if (bin) {';
            html += '    input.value = bin.name;';
            html += '    idField.value = bin.id;';
            html += '    input.classList.remove("invalid");';
            html += '    input.classList.add("valid");';
            html += '  } else if (input.value.trim()) {';
            html += '    idField.value = "";';
            html += '    input.classList.remove("valid");';
            html += '    input.classList.add("invalid");';
            html += '  } else {';
            html += '    idField.value = "";';
            html += '    input.classList.remove("valid", "invalid");';
            html += '  }';
            html += '  hideBinDropdown();';
            html += '}';
            html += 'function showBinDropdown() {';
            html += '  var dd = document.getElementById("binDropdown");';
            html += '  dd.innerHTML = "";';
            html += '  storageBins.forEach(function(bin) {';
            html += '    var opt = document.createElement("div");';
            html += '    opt.className = "bin-dropdown-item";';
            html += '    opt.textContent = bin.name;';
            html += '    opt.onclick = function() { selectBin(bin); };';
            html += '    dd.appendChild(opt);';
            html += '  });';
            html += '  dd.classList.add("show");';
            html += '}';
            html += 'function hideBinDropdown() { document.getElementById("binDropdown").classList.remove("show"); }';
            html += 'function toggleDropdown() {';
            html += '  var dd = document.getElementById("binDropdown");';
            html += '  if (dd.classList.contains("show")) hideBinDropdown();';
            html += '  else showBinDropdown();';
            html += '}';
            html += 'function selectBin(bin) {';
            html += '  document.getElementById("storageBinInput").value = bin.name;';
            html += '  document.getElementById("storageBinId").value = bin.id;';
            html += '  document.getElementById("storageBinInput").classList.add("valid");';
            html += '  hideBinDropdown();';
            html += '}';
            html += 'document.addEventListener("click", function(e) { if (!e.target.closest(".bin-combo-wrapper")) hideBinDropdown(); });';
            html += 'var storageScanTimer = null;';
            html += 'document.getElementById("storageBinInput").addEventListener("input", function(e) {';
            html += '  var inp = this;';
            html += '  if (storageScanTimer) clearTimeout(storageScanTimer);';
            html += '  storageScanTimer = setTimeout(function() {';
            html += '    var val = inp.value.trim();';
            html += '    if (val.length >= 2) { validateBin(); }';
            html += '  }, 100);';
            html += '});';
            html += '</script>';

            // Add CSS for scannable bins
            html += '<style>';
            html += '.bin-combo-wrapper { position: relative; display: flex; }';
            html += '.bin-scan-input { flex: 1; padding: 14px; border: 2px solid #e5e7eb; border-radius: 8px 0 0 8px; font-size: 16px; }';
            html += '.bin-scan-input.valid { border-color: #22c55e; background: #f0fdf4; }';
            html += '.bin-scan-input.invalid { border-color: #ef4444; background: #fef2f2; }';
            html += '.bin-dropdown-btn { padding: 14px 18px; background: #1a365d; color: white; border: none; border-radius: 0 8px 8px 0; cursor: pointer; font-size: 16px; }';
            html += '.bin-dropdown-list { position: absolute; top: 100%; left: 0; right: 0; background: white; border: 2px solid #e5e7eb; border-radius: 8px; max-height: 200px; overflow-y: auto; display: none; z-index: 100; margin-top: 4px; }';
            html += '.bin-dropdown-list.show { display: block; }';
            html += '.bin-dropdown-item { padding: 14px 16px; cursor: pointer; border-bottom: 1px solid #e5e7eb; }';
            html += '.bin-dropdown-item:hover { background: #f0f4f8; }';
            html += '.bin-dropdown-item:last-child { border-bottom: none; }';
            html += '</style>';

            html += '<div class="qc-nav">';
            if (lineIndex > 1) {
                html += '<a href="' + getSuiteletUrl('putaway_line', {qc_id: qcId, line: lineIndex - 1}) + '" class="nav-btn back">← Back</a>';
            } else {
                html += '<a href="' + getSuiteletUrl('putaway', {qc_id: qcId}) + '" class="nav-btn back">← Back</a>';
            }
            html += '<button type="submit" class="nav-btn next" id="putAwayBtn" onclick="this.disabled=true;this.textContent=\\\'Processing...\\\';this.style.opacity=\\\'0.6\\\';this.form.submit();" ' + (storageBins.length === 0 ? 'disabled' : '') + '>Put Away →</button>';
            html += '</div>';
            html += '</form>';

            html += getFooter();
            response.write(html);
        }

        function processPutawayLine(request, response) {
            var params = request.parameters;
            var qcId = params.qc_id;
            var qcLineId = params.qc_line_id;
            var lineIndex = parseInt(params.line_index);
            var totalLines = parseInt(params.total_lines);
            var itemId = params.item_id;
            var quantity = parseFloat(params.quantity);
            var toBin = params.to_bin;
            var locationId = params.location_id;
            var irId = params.ir_id;

            // Look up source bin from Item Receipt
            var fromBin = null;
            if (irId) {
                try {
                    var irRec = record.load({type: record.Type.ITEM_RECEIPT, id: irId});
                    var irLineCount = irRec.getLineCount({sublistId: 'item'});
                    for (var li = 0; li < irLineCount; li++) {
                        var lineItemId = irRec.getSublistValue({sublistId: 'item', fieldId: 'item', line: li});
                        if (lineItemId == itemId) {
                            try {
                                var invDetailSrc = irRec.getSublistSubrecord({
                                    sublistId: 'item',
                                    fieldId: 'inventorydetail',
                                    line: li
                                });
                                if (invDetailSrc) {
                                    fromBin = invDetailSrc.getSublistValue({
                                        sublistId: 'inventoryassignment',
                                        fieldId: 'binnumber',
                                        line: 0
                                    });
                                    if (fromBin) break;
                                }
                            } catch(e) {}
                        }
                    }
                } catch(e) {
                    log.error('Error loading IR for bin lookup', e);
                }
            }

            // Create Bin Transfer only if we have both bins
            if (!fromBin) {
                log.debug('No source bin found', {itemId: itemId, irId: irId});
                // Navigate to next without creating transfer
                if (lineIndex < totalLines) {
                    response.write('<script>window.location.href="' + getSuiteletUrl('putaway_line', {qc_id: qcId, line: lineIndex + 1}) + '";</script>');
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('putaway_complete', {qc_id: qcId}) + '";</script>');
                }
                return;
            }

            try {
                var binTransfer = record.create({
                    type: record.Type.BIN_TRANSFER,
                    isDynamic: true
                });
                binTransfer.setValue({fieldId: 'location', value: locationId});
                binTransfer.setValue({fieldId: 'memo', value: 'WMS Put-Away from QC-' + qcId});

                binTransfer.selectNewLine({sublistId: 'inventory'});
                binTransfer.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: itemId});
                binTransfer.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'quantity', value: quantity});

                // Set inventory detail for bin transfer
                var invDetail = binTransfer.getCurrentSublistSubrecord({
                    sublistId: 'inventory',
                    fieldId: 'inventorydetail'
                });
                invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: fromBin});
                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'tobinnumber', value: toBin});
                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: quantity});
                invDetail.commitLine({sublistId: 'inventoryassignment'});

                binTransfer.commitLine({sublistId: 'inventory'});
                binTransfer.save();
            } catch(e) {
                log.error('Error creating bin transfer', e);
            }

            // Navigate to next line or completion
            if (lineIndex < totalLines) {
                response.write('<script>window.location.href="' + getSuiteletUrl('putaway_line', {qc_id: qcId, line: lineIndex + 1}) + '";</script>');
            } else {
                response.write('<script>window.location.href="' + getSuiteletUrl('putaway_complete', {qc_id: qcId}) + '";</script>');
            }
        }

        function completePutaway(response, qcId) {
            var html = getHeader('Put-Away Complete', null, true);

            html += '<div class="success-page">';
            html += '<div class="success-icon">✓</div>';
            html += '<h1>Put-Away Complete!</h1>';
            html += '<p style="color:#6b7280;margin-bottom:24px">All items have been moved to storage bins</p>';
            html += '</div>';

            html += '<div class="action-buttons">';
            html += '<a href="' + getSuiteletUrl('qc_view', {qc_id: qcId}) + '" class="btn btn-primary btn-block">View QC Report</a>';
            html += '<a href="' + getSuiteletUrl('quality') + '" class="btn btn-secondary btn-block">Back to Quality</a>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-secondary btn-block">Back to Home</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== HELPER FUNCTIONS ====================
        function getSuiteletUrl(action, params) {
            var scriptUrl = url.resolveScript({
                scriptId: 'customscript_wms_suitelet',
                deploymentId: 'customdeploy_wms_suitelet'
            });
            scriptUrl += '&action=' + action;
            if (params) {
                for (var key in params) {
                    if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
                        scriptUrl += '&' + key + '=' + encodeURIComponent(params[key]);
                    }
                }
            }
            return scriptUrl;
        }

        function getInventorySuiteletUrl(action, params) {
            var scriptUrl = url.resolveScript({
                scriptId: 'customscript_wms_inventory_sl',
                deploymentId: 'customdeploy_wms_inventory_sl'
            });
            if (action) {
                scriptUrl += '&action=' + action;
            }
            if (params) {
                for (var key in params) {
                    if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
                        scriptUrl += '&' + key + '=' + encodeURIComponent(params[key]);
                    }
                }
            }
            return scriptUrl;
        }

        function getReturnSuiteletUrl(action, params) {
            var scriptUrl = url.resolveScript({
                scriptId: 'customscript_wms_return_sl',
                deploymentId: 'customdeploy_wms_return_sl'
            });
            if (action) {
                scriptUrl += '&action=' + action;
            }
            if (params) {
                for (var key in params) {
                    if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
                        scriptUrl += '&' + key + '=' + encodeURIComponent(params[key]);
                    }
                }
            }
            return scriptUrl;
        }

        function getLabelsSuiteletUrl(action, params) {
            var scriptUrl = url.resolveScript({
                scriptId: 'customscript_wms_labels_sl',
                deploymentId: 'customdeploy_wms_labels_sl'
            });
            if (action) {
                scriptUrl += '&action=' + action;
            }
            if (params) {
                for (var key in params) {
                    if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
                        scriptUrl += '&' + key + '=' + encodeURIComponent(params[key]);
                    }
                }
            }
            return scriptUrl;
        }

        function getPickingSuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_new_picking_sl',
                deploymentId: 'customdeploy_wms_new_picking_sl'
            });
        }

        function getPackingSuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_packing_sl',
                deploymentId: 'customdeploy_wms_packing_sl'
            });
        }

        function getShippingSuiteletUrl(action, params) {
            var scriptUrl = url.resolveScript({
                scriptId: 'customscript_wms_shipping_sl',
                deploymentId: 'customdeploy_wms_shipping_sl'
            });
            if (action) {
                scriptUrl += '&action=' + action;
            }
            if (params) {
                for (var key in params) {
                    if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
                        scriptUrl += '&' + key + '=' + encodeURIComponent(params[key]);
                    }
                }
            }
            return scriptUrl;
        }

        function getLocations() {
            var locations = [];
            try {
                search.create({
                    type: 'location',
                    filters: [['isinactive', 'is', 'F']],
                    columns: ['internalid']
                }).run().each(function(r) {
                    var locId = r.id;
                    // Use lookupFields to get name safely
                    try {
                        var fields = search.lookupFields({
                            type: 'location',
                            id: locId,
                            columns: ['name']
                        });
                        locations.push({id: locId, name: fields.name || 'Location ' + locId});
                    } catch(e) {
                        locations.push({id: locId, name: 'Location ' + locId});
                    }
                    return true;
                });
            } catch(e) {
                log.error('Error loading locations', e);
            }
            return locations;
        }

        // Get bins by type for a specific location
        // binType: 1 = Receive, 2 = QC, 3 = Storage
        function getBinsByType(locationId, binType) {
            var bins = [];
            try {
                search.create({
                    type: 'bin',
                    filters: [
                        ['location', 'anyof', locationId],
                        'AND',
                        ['custrecord_type', 'anyof', binType]
                    ],
                    columns: ['internalid', 'binnumber']
                }).run().each(function(r) {
                    bins.push({
                        id: r.id,
                        name: r.getValue('binnumber') || 'Bin ' + r.id
                    });
                    return true;
                });
            } catch(e) {
                log.error('Error loading bins', e);
            }
            return bins;
        }

        // Get item inventory details (serialized, lot, bin-enabled)
        function getItemInventoryDetails(itemId) {
            var details = {
                isInventory: false,
                isSerialized: false,
                isLot: false,
                useBins: false
            };
            try {
                var itemFields = search.lookupFields({
                    type: search.Type.ITEM,
                    id: itemId,
                    columns: ['type', 'isserialitem', 'islotitem', 'usebins']
                });
                var itemType = itemFields.type ? itemFields.type[0].value : '';
                details.isInventory = (itemType === 'InvtPart' || itemType === 'Assembly' || itemType === 'Kit');
                details.isSerialized = itemFields.isserialitem === true || itemFields.isserialitem === 'T';
                details.isLot = itemFields.islotitem === true || itemFields.islotitem === 'T';
                details.useBins = itemFields.usebins === true || itemFields.usebins === 'T';
            } catch(e) {
                log.error('Error getting item details', e);
            }
            return details;
        }

        function getQuickStats() {
            var stats = {pendingPO: 0, pendingQC: 0, todayReceipts: 0};
            var currentUserId = runtime.getCurrentUser().id;

            try {
                search.create({
                    type: search.Type.PURCHASE_ORDER,
                    filters: [
                        ['mainline', 'is', 'T'], 'AND',
                        ['status', 'anyof', 'PurchOrd:B', 'PurchOrd:D', 'PurchOrd:E']
                    ],
                    columns: [search.createColumn({name: 'internalid', summary: search.Summary.COUNT})]
                }).run().each(function(r) {
                    stats.pendingPO = parseInt(r.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });
            } catch(e) {}

            try {
                search.create({
                    type: 'customrecord_qc_header',
                    filters: [['custrecord_qch_status', 'anyof', ['1', '2']]],
                    columns: [search.createColumn({name: 'internalid', summary: search.Summary.COUNT})]
                }).run().each(function(r) {
                    stats.pendingQC = parseInt(r.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });
            } catch(e) {}

            try {
                search.create({
                    type: search.Type.ITEM_RECEIPT,
                    filters: [
                        ['mainline', 'is', 'T'], 'AND',
                        ['trandate', 'on', 'today'], 'AND',
                        ['createdby', 'anyof', currentUserId]
                    ],
                    columns: [search.createColumn({name: 'internalid', summary: search.Summary.COUNT})]
                }).run().each(function(r) {
                    stats.todayReceipts = parseInt(r.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });
            } catch(e) {}

            return stats;
        }

        function getInitials(name) {
            if (!name) return '?';
            var parts = name.split(' ');
            if (parts.length >= 2) {
                return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
            }
            return name.substring(0, 2).toUpperCase();
        }

        function formatDateTime(date) {
            var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            return days[date.getDay()] + ', ' + months[date.getMonth()] + ' ' + date.getDate() + ', ' + date.getFullYear();
        }

        function escapeHtml(str) {
            if (!str) return '';
            return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }

        function getHeader(title, locationSession, showBack) {
            var currentUser = runtime.getCurrentUser();
            var html = '<!DOCTYPE html><html><head>';
            html += '<meta charset="UTF-8">';
            html += '<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">';
            html += '<title>WMS - ' + title + '</title>';
            html += getStyles();
            html += '</head><body>';

            // Slide-out Navigation Menu
            html += '<div id="navOverlay" class="nav-overlay" onclick="closeNav()"></div>';
            html += '<div id="navMenu" class="nav-menu">';
            html += '<div class="nav-menu-header">';
            html += '<div class="menu-user-avatar">' + getInitials(currentUser.name) + '</div>';
            html += '<div class="menu-user-info">';
            html += '<div class="menu-user-name">' + currentUser.name + '</div>';
            html += '<div class="menu-user-role">' + currentUser.role + '</div>';
            html += '</div>';
            html += '<button class="nav-close" onclick="closeNav()">✕</button>';
            html += '</div>';
            html += '<div class="nav-menu-items">';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="nav-menu-item"><span class="nav-item-icon">🏠</span><span class="nav-item-text">Home</span></a>';
            html += '<a href="' + getSuiteletUrl('receiving') + '" class="nav-menu-item"><span class="nav-item-icon">📦</span><span class="nav-item-text">Receiving</span></a>';
            html += '<a href="' + getSuiteletUrl('quality') + '" class="nav-menu-item"><span class="nav-item-icon">✅</span><span class="nav-item-text">Quality</span></a>';
            html += '<a href="' + getPickingSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📋</span><span class="nav-item-text">Picking</span></a>';
            html += '<a href="' + getPackingSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📦</span><span class="nav-item-text">Packing</span></a>';
            html += '<a href="' + getShippingSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">🚚</span><span class="nav-item-text">Shipping</span></a>';
            html += '<a href="' + getInventorySuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📊</span><span class="nav-item-text">Inventory</span></a>';
            html += '<a href="' + getReturnSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">↩️</span><span class="nav-item-text">Returns</span></a>';
            html += '<a href="' + getLabelsSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">🏷️</span><span class="nav-item-text">Labels</span></a>';
            html += '</div>';
            html += '<div class="nav-menu-footer">';
            html += '<div class="nav-footer-text">WMS v1.0</div>';
            html += '</div>';
            html += '</div>';

            // Top Navigation
            html += '<nav class="top-nav">';
            if (showBack) {
                html += '<a href="javascript:history.back()" class="nav-back">←</a>';
            } else {
                html += '<div class="nav-spacer"></div>';
            }
            html += '<div class="nav-title">' + title + '</div>';
            html += '<button class="hamburger" onclick="openNav()"><span></span><span></span><span></span></button>';
            html += '</nav>';

            // Navigation JS
            html += '<script>';
            html += 'function openNav(){document.getElementById("navMenu").classList.add("open");document.getElementById("navOverlay").classList.add("open")}';
            html += 'function closeNav(){document.getElementById("navMenu").classList.remove("open");document.getElementById("navOverlay").classList.remove("open")}';
            html += '</script>';

            html += '<main class="main-content">';

            return html;
        }

        function getFooter() {
            return '</main></body></html>';
        }

        function getStyles() {
            return '<style>' +
            // Reset & Base
            '*{margin:0;padding:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent}' +
            'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f0f2f5;min-height:100vh}' +

            // Navigation
            '.top-nav{position:fixed;top:0;left:0;right:0;height:56px;background:#1a365d;display:flex;align-items:center;padding:0 16px;z-index:1000}' +
            '.nav-back{color:#fff;font-size:24px;text-decoration:none;width:40px;display:flex;align-items:center;justify-content:center}' +
            '.nav-title{color:#fff;font-size:18px;font-weight:600;flex:1;text-align:center}' +
            '.nav-spacer{width:40px}' +

            // Hamburger Button
            '.hamburger{width:40px;height:40px;background:none;border:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;cursor:pointer;padding:8px}' +
            '.hamburger span{display:block;width:22px;height:2px;background:#fff;border-radius:2px;transition:all .3s}' +

            // Overlay
            '.nav-overlay{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.5);z-index:1999;opacity:0;visibility:hidden;transition:all .3s}' +
            '.nav-overlay.open{opacity:1;visibility:visible}' +

            // Slide-out Menu
            '.nav-menu{position:fixed;top:0;right:-280px;width:280px;height:100%;background:#fff;z-index:2000;display:flex;flex-direction:column;transition:right .3s ease;box-shadow:-4px 0 20px rgba(0,0,0,.15)}' +
            '.nav-menu.open{right:0}' +
            '.nav-menu-header{background:linear-gradient(135deg,#1a365d,#2c5282);padding:24px 16px;display:flex;align-items:center;gap:12px}' +
            '.menu-user-avatar{width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:600;color:#fff}' +
            '.menu-user-info{flex:1}' +
            '.menu-user-name{color:#fff;font-size:16px;font-weight:600}' +
            '.menu-user-role{color:rgba(255,255,255,.7);font-size:13px}' +
            '.nav-close{width:32px;height:32px;background:rgba(255,255,255,.1);border:none;border-radius:50%;color:#fff;font-size:18px;cursor:pointer}' +
            '.nav-menu-items{flex:1;padding:16px 0;overflow-y:auto}' +
            '.nav-menu-item{display:flex;align-items:center;padding:14px 20px;text-decoration:none;color:#1a365d;font-size:16px;transition:background .2s}' +
            '.nav-menu-item:active{background:#f3f4f6}' +
            '.nav-menu-item.disabled{opacity:.5}' +
            '.nav-item-icon{width:32px;font-size:20px}' +
            '.nav-item-text{flex:1;font-weight:500}' +
            '.nav-item-badge{background:#fef3c7;color:#d97706;font-size:11px;padding:2px 8px;border-radius:10px}' +
            '.nav-menu-footer{padding:16px 20px;border-top:1px solid #e5e7eb}' +
            '.nav-footer-text{color:#9ca3af;font-size:13px;text-align:center}' +

            // Main Content
            '.main-content{padding:72px 16px 24px;max-width:600px;margin:0 auto}' +

            // Welcome Section
            '.welcome-section{background:linear-gradient(135deg,#1a365d 0%,#2c5282 100%);border-radius:16px;padding:32px 24px;color:#fff;margin-bottom:24px}' +
            '.welcome-content h1{font-size:24px;font-weight:300;margin-bottom:20px}' +
            '.user-info{display:flex;align-items:center;gap:16px;margin-bottom:16px}' +
            '.user-avatar{width:56px;height:56px;border-radius:50%;background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:600}' +
            '.user-name{font-size:18px;font-weight:600}' +
            '.user-role{font-size:14px;opacity:.8}' +
            '.date-time{font-size:14px;opacity:.7}' +

            // Modules
            '.modules-section{margin-bottom:24px}' +
            '.modules-section h2{font-size:18px;color:#1a365d;margin-bottom:16px;font-weight:600}' +
            '.modules-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}' +
            '.module-card{background:#fff;border-radius:16px;padding:20px 16px;text-align:center;text-decoration:none;color:#1e293b;box-shadow:0 2px 8px rgba(0,0,0,.06);transition:transform .2s,box-shadow .2s}' +
            '.module-card.active:hover{transform:translateY(-2px);box-shadow:0 4px 16px rgba(0,0,0,.1)}' +
            '.module-card.disabled{opacity:.6;pointer-events:none}' +
            '.module-icon{font-size:32px;margin-bottom:8px}' +
            '.module-name{font-size:14px;font-weight:600;color:#1e293b;margin-bottom:4px}' +
            '.module-desc{font-size:11px;color:#64748b;margin-bottom:8px}' +
            '.module-status{font-size:10px;padding:4px 8px;border-radius:12px;display:inline-block}' +
            '.module-status.available{background:#dcfce7;color:#166534}' +
            '.module-status.coming-soon{background:#fef3c7;color:#92400e}' +

            // Quick Stats
            '.quick-stats{background:#fff;border-radius:16px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.quick-stats h2{font-size:16px;color:#1a365d;margin-bottom:16px;font-weight:600}' +
            '.stats-row{display:flex;justify-content:space-around}' +
            '.stat-item{text-align:center}' +
            '.stat-num{display:block;font-size:28px;font-weight:700;color:#2563eb}' +
            '.stat-label{font-size:12px;color:#6b7280}' +

            // Coming Soon Page
            '.coming-soon-page{text-align:center;padding:60px 20px}' +
            '.coming-soon-icon{font-size:64px;margin-bottom:20px}' +
            '.coming-soon-page h1{font-size:28px;color:#1a365d;margin-bottom:12px}' +
            '.coming-soon-page p{color:#6b7280;margin-bottom:8px}' +
            '.coming-soon-sub{font-size:14px;margin-bottom:32px}' +

            // Error Page
            '.error-page{text-align:center;padding:60px 20px}' +
            '.error-icon{font-size:48px;margin-bottom:16px}' +
            '.error-page h2{color:#1a365d;margin-bottom:12px}' +
            '.error-page p{color:#6b7280;margin-bottom:24px}' +

            // Page Title
            '.page-title{text-align:center;margin-bottom:24px}' +
            '.page-title h1{font-size:24px;color:#1a365d;margin-bottom:8px}' +
            '.page-title p{color:#6b7280;font-size:14px}' +

            // Location Selection
            '.location-selection h2{font-size:16px;color:#1a365d;margin-bottom:16px;font-weight:600}' +
            '.location-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}' +
            '.location-card{background:#fff;border-radius:12px;padding:24px 16px;text-align:center;text-decoration:none;color:#1a365d;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.location-card:active{background:#f3f4f6}' +
            '.location-icon{font-size:32px;margin-bottom:8px}' +
            '.location-name{font-size:14px;font-weight:600}' +
            '.no-locations{text-align:center;padding:40px;color:#6b7280}' +

            // Locked Location Bar
            '.locked-location-bar{display:flex;align-items:center;justify-content:space-between;background:#e0e7ff;padding:12px 16px;border-radius:12px;margin-bottom:16px}' +
            '.locked-location-bar.fixed{background:#1e40af;color:#fff;border-radius:0;margin:-16px -16px 16px;padding:12px 16px}' +
            '.location-info{display:flex;align-items:center;gap:8px}' +
            '.location-icon{font-size:16px}' +
            '.location-text{font-size:14px;font-weight:500}' +
            '.change-location-btn{color:#3730a3;font-size:13px;text-decoration:none;font-weight:500}' +
            '.locked-badge{font-size:12px;opacity:.8}' +

            // Token Usage Bar
            '.token-usage-bar{display:flex;flex-wrap:wrap;gap:12px;background:#f0fdf4;border:1px solid #86efac;padding:10px 14px;border-radius:10px;margin-bottom:16px;font-size:12px}' +
            '.usage-item{display:flex;align-items:center;gap:4px}' +
            '.usage-label{color:#166534;font-weight:500}' +
            '.usage-value{color:#15803d;font-weight:600}' +
            '.usage-item.cost{margin-left:auto;background:#dcfce7;padding:4px 10px;border-radius:6px}' +
            '.usage-item.cost .usage-value{color:#166534;font-size:13px}' +

            // AI Upload Banner
            '.ai-upload-banner{margin-bottom:16px}' +
            '.ai-upload-btn{display:flex;align-items:center;background:linear-gradient(135deg,#667eea 0%,#764ba2 100%);border-radius:16px;padding:16px 20px;text-decoration:none;color:#fff;box-shadow:0 4px 15px rgba(102,126,234,.4)}' +
            '.ai-upload-btn:active{transform:scale(.98)}' +
            '.ai-icon{font-size:32px;margin-right:16px}' +
            '.ai-btn-text{flex:1}' +
            '.ai-btn-title{font-size:18px;font-weight:700;margin-bottom:2px}' +
            '.ai-btn-desc{font-size:13px;opacity:.9}' +
            '.ai-arrow{font-size:24px;opacity:.8}' +

            // Search Bar
            '.search-bar{margin-bottom:16px}' +
            '.search-form{display:flex;gap:8px}' +
            '.search-input-group{flex:1;display:flex;align-items:center;background:#fff;border-radius:12px;padding:0 12px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.search-icon{font-size:16px;color:#6b7280}' +
            '.search-input{flex:1;border:none;padding:14px 12px;font-size:16px;outline:none;background:none}' +
            '.search-btn{background:#2563eb;color:#fff;border:none;padding:14px 20px;border-radius:12px;font-size:14px;font-weight:600}' +

            // Results Header
            '.results-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}' +
            '.results-count{font-size:14px;color:#6b7280}' +
            '.clear-search{color:#2563eb;font-size:14px;text-decoration:none}' +

            // PO List
            '.po-list{display:flex;flex-direction:column;gap:8px}' +
            '.po-card{display:flex;align-items:center;background:#fff;border-radius:12px;padding:16px;text-decoration:none;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.po-card:active{background:#f9fafb}' +
            '.po-card.has-draft{border-left:4px solid #f59e0b}' +
            '.po-main{flex:1;min-width:0}' +
            '.po-number{font-size:16px;font-weight:600;color:#1a365d}' +
            '.po-vendor{font-size:13px;color:#6b7280;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
            '.po-meta{text-align:right;margin-right:12px}' +
            '.po-date{font-size:13px;color:#374151}' +
            '.draft-badge{font-size:11px;color:#d97706;background:#fef3c7;padding:2px 8px;border-radius:10px;margin-top:4px}' +
            '.po-arrow{color:#9ca3af;font-size:18px}' +

            // Empty State
            '.empty-state{background:#fff;border-radius:12px;padding:48px 24px;text-align:center}' +
            '.empty-icon{font-size:48px;margin-bottom:12px}' +
            '.empty-text{color:#6b7280;font-size:16px;margin-bottom:16px}' +
            '.page-content{padding:16px}' +

            // Pagination
            '.pagination{margin-top:20px;text-align:center}' +
            '.pagination-info{color:#6b7280;font-size:14px;margin-bottom:12px}' +
            '.pagination-buttons{display:flex;gap:12px;justify-content:center}' +

            // Buttons
            '.btn{display:inline-flex;align-items:center;justify-content:center;padding:14px 24px;border-radius:12px;font-size:16px;font-weight:600;text-decoration:none;border:none;cursor:pointer}' +
            '.btn-block{width:100%}' +
            '.btn-lg{padding:18px 24px;font-size:18px}' +
            '.btn-primary{background:#2563eb;color:#fff}' +
            '.btn-secondary{background:#e5e7eb;color:#374151}' +
            '.btn-success{background:#059669;color:#fff}' +
            '.btn-warning{background:#f59e0b;color:#fff}' +
            '.btn-danger{background:#dc2626;color:#fff}' +
            '.btn-edit{background:#8b5cf6;color:#fff}' +

            // PO Header
            '.po-header{background:#fff;border-radius:12px;padding:20px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.po-header-main{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}' +
            '.po-id{font-size:20px;font-weight:700;color:#1a365d}' +
            '.po-status{font-size:12px;background:#e5e7eb;color:#374151;padding:4px 12px;border-radius:12px}' +
            '.po-details{border-top:1px solid #e5e7eb;padding-top:12px}' +
            '.detail-row{display:flex;justify-content:space-between;padding:6px 0}' +
            '.detail-label{color:#6b7280;font-size:14px}' +
            '.detail-value{color:#1a365d;font-weight:500;font-size:14px}' +

            // Draft Notice
            '.draft-notice{display:flex;align-items:center;gap:8px;background:#fef3c7;padding:12px 16px;border-radius:12px;margin-bottom:16px;font-size:14px;color:#92400e}' +
            '.draft-icon{font-size:16px}' +

            // Quick Actions
            '.quick-actions{display:flex;gap:8px;margin-bottom:16px}' +
            '.quick-action-btn{flex:1;padding:12px;background:#fff;border:1px solid #e5e7eb;border-radius:8px;font-size:14px;font-weight:500;color:#374151}' +
            '.quick-action-btn:active{background:#f3f4f6}' +
            '.quick-action-btn.save-draft{color:#f59e0b;border-color:#fcd34d}' +

            // Line Items
            '.line-items{margin-bottom:100px}' +
            '.line-items-header{font-size:14px;font-weight:600;color:#1a365d;margin-bottom:12px}' +
            '.line-item{background:#fff;border-radius:12px;padding:16px;margin-bottom:12px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.line-item-header{display:flex;align-items:center;gap:10px;margin-bottom:12px}' +
            '.line-number{background:#e5e7eb;color:#374151;padding:4px 8px;border-radius:6px;font-size:12px;font-weight:600}' +
            '.line-item-name{font-size:15px;font-weight:600;color:#1a365d;flex:1}' +
            '.line-item-body{display:flex;align-items:center;flex-wrap:wrap;gap:16px}' +
            '.qty-display{display:flex;gap:16px}' +
            '.qty-box{text-align:center}' +
            '.qty-box .qty-value{display:block;font-size:18px;font-weight:600;color:#1a365d}' +
            '.qty-box .qty-label{font-size:11px;color:#6b7280}' +
            '.qty-box.pending .qty-value{color:#2563eb}' +
            '.qty-input-section{margin-left:auto}' +
            '.qty-input-section label{display:block;font-size:11px;color:#6b7280;margin-bottom:4px;text-align:center}' +
            '.qty-stepper{display:flex;align-items:center;background:#f3f4f6;border-radius:8px}' +
            '.stepper-btn{width:44px;height:44px;border:none;background:none;font-size:20px;cursor:pointer;color:#374151}' +
            '.stepper-btn:active{background:#e5e7eb}' +
            '.qty-input{width:60px;text-align:center;border:none;background:none;font-size:18px;font-weight:600;color:#1a365d}' +
            '.no-items{background:#fff;border-radius:12px;padding:32px;text-align:center;color:#6b7280}' +

            // Item Type Badges
            '.item-type-badge{font-size:10px;padding:2px 8px;border-radius:10px;font-weight:600;margin-left:8px}' +
            '.item-type-badge.serial{background:#dbeafe;color:#1d4ed8}' +
            '.item-type-badge.lot{background:#fef3c7;color:#d97706}' +

            // Bin Selection
            '.bin-selection{margin-top:12px;padding-top:12px;border-top:1px solid #e5e7eb}' +
            '.bin-selection label{display:block;font-size:13px;color:#374151;margin-bottom:6px;font-weight:500}' +
            '.bin-select{width:100%;padding:12px;border:1px solid #e5e7eb;border-radius:8px;font-size:15px;background:#fff;color:#1a365d}' +

            // Serial Number Section
            '.serial-section{margin-top:12px;padding-top:12px;border-top:1px solid #e5e7eb}' +
            '.serial-section label{display:block;font-size:13px;color:#374151;margin-bottom:6px;font-weight:500}' +
            '.serial-count{color:#6b7280;font-weight:400}' +
            '.serial-scan-input{display:flex;gap:8px;margin-bottom:8px}' +
            '.serial-scan{flex:1;padding:12px;border:1px solid #e5e7eb;border-radius:8px;font-size:15px}' +
            '.scan-add-btn{background:#2563eb;color:#fff;border:none;padding:12px 16px;border-radius:8px;font-weight:600;font-size:14px}' +
            '.serial-list{display:flex;flex-wrap:wrap;gap:6px}' +
            '.serial-tag{display:inline-flex;align-items:center;background:#e0e7ff;color:#3730a3;padding:6px 10px;border-radius:6px;font-size:13px;font-weight:500}' +
            '.serial-tag button{background:none;border:none;color:#6366f1;margin-left:6px;font-size:14px;cursor:pointer;padding:0 4px}' +

            // Lot Number Section
            '.lot-section{margin-top:12px;padding-top:12px;border-top:1px solid #e5e7eb}' +
            '.lot-section label{display:block;font-size:13px;color:#374151;margin-bottom:6px;font-weight:500}' +
            '.lot-input{width:100%;padding:12px;border:1px solid #e5e7eb;border-radius:8px;font-size:15px}' +

            // Form Actions
            '.form-actions{position:fixed;bottom:0;left:0;right:0;padding:16px;background:#fff;border-top:1px solid #e5e7eb;box-shadow:0 -4px 12px rgba(0,0,0,.05)}' +

            // Save Indicator
            '.save-indicator{position:fixed;bottom:100px;left:50%;transform:translateX(-50%);background:#059669;color:#fff;padding:10px 20px;border-radius:20px;font-size:14px;font-weight:500;animation:fadeIn .3s}' +
            '@keyframes fadeIn{from{opacity:0;transform:translate(-50%,10px)}to{opacity:1;transform:translate(-50%,0)}}' +

            // QC List
            '.tabs-container{display:flex;background:#fff;border-radius:12px;padding:4px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.tab{flex:1;padding:12px;text-align:center;border-radius:8px;text-decoration:none;color:#6b7280;font-size:14px;font-weight:500}' +
            '.tab.active{background:#2563eb;color:#fff}' +
            '.qc-list{display:flex;flex-direction:column;gap:12px}' +
            '.qc-card{display:flex;align-items:center;background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.qc-card-main{flex:1}' +
            '.qc-number{font-size:16px;font-weight:700;color:#1a365d}' +
            '.qc-po{font-size:14px;color:#2563eb;font-weight:500}' +
            '.qc-ir{font-size:13px;color:#374151}' +
            '.qc-vendor{font-size:13px;color:#6b7280}' +
            '.qc-progress{display:flex;align-items:center;gap:8px;margin-top:8px}' +
            '.progress-bar{flex:1;height:6px;background:#e5e7eb;border-radius:3px;overflow:hidden}' +
            '.progress-fill{height:100%;background:linear-gradient(90deg,#2563eb,#059669)}' +
            '.progress-text{font-size:12px;color:#6b7280}' +
            '.qc-result{font-size:12px;padding:4px 10px;border-radius:10px;margin-top:8px;display:inline-block}' +
            '.qc-result.success{background:#d1fae5;color:#059669}' +
            '.qc-result.danger{background:#fee2e2;color:#dc2626}' +
            '.qc-result.warning{background:#fef3c7;color:#d97706}' +
            '.qc-action{margin-left:12px}' +

            // QC Line Page
            '.qc-progress-header{display:flex;justify-content:space-between;align-items:center;background:#fff;padding:16px;border-radius:12px;margin-bottom:12px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.qc-info{display:flex;flex-direction:column}' +
            '.qc-name{font-size:16px;font-weight:600;color:#1a365d}' +
            '.qc-ir{font-size:13px;color:#6b7280}' +
            '.qc-step{display:flex;align-items:baseline;gap:4px}' +
            '.step-current{font-size:32px;font-weight:700;color:#2563eb}' +
            '.step-divider{font-size:20px;color:#9ca3af}' +
            '.step-total{font-size:18px;color:#6b7280}' +

            '.progress-dots{display:flex;justify-content:center;gap:6px;margin-bottom:16px;flex-wrap:wrap}' +
            '.dot{width:10px;height:10px;border-radius:50%;background:#e5e7eb}' +
            '.dot.completed{background:#059669}' +
            '.dot.current{background:#2563eb;transform:scale(1.4)}' +
            '.dot-more{font-size:10px;color:#6b7280;display:flex;align-items:center}' +

            '.item-card{background:linear-gradient(135deg,#1a365d,#2c5282);color:#fff;padding:20px;border-radius:12px;margin-bottom:16px}' +
            '.item-card .item-name{font-size:18px;font-weight:600}' +
            '.item-card .item-desc{font-size:14px;opacity:.8;margin-top:4px}' +
            '.item-card .item-qty{margin-top:12px;font-size:15px}' +

            '.inspection-list{display:flex;flex-direction:column;gap:12px;margin-bottom:16px}' +
            '.inspection-item{background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.inspection-header{display:flex;align-items:center;gap:10px;margin-bottom:12px}' +
            '.inspection-icon{font-size:20px}' +
            '.inspection-title{font-size:15px;font-weight:600;color:#1a365d}' +
            '.check-buttons{display:flex;gap:8px}' +
            '.check-btn{flex:1;padding:14px 8px;border:2px solid #e5e7eb;border-radius:10px;text-align:center;cursor:pointer}' +
            '.check-btn input{display:none}' +
            '.check-btn span{font-size:14px;font-weight:500;color:#374151}' +
            '.check-btn.pass.selected{border-color:#059669;background:#d1fae5}' +
            '.check-btn.pass.selected span{color:#059669}' +
            '.check-btn.fail.selected{border-color:#dc2626;background:#fee2e2}' +
            '.check-btn.fail.selected span{color:#dc2626}' +
            '.check-btn.na.selected{border-color:#6b7280;background:#f3f4f6}' +
            '.check-btn.na.selected span{color:#374151}' +
            '.comment-input{width:100%;padding:12px;border:1px solid #e5e7eb;border-radius:8px;font-size:14px;margin-top:10px}' +
            '.qty-verify{display:flex;gap:8px;margin-top:10px}' +
            '.verified-qty{width:100px;padding:12px;border:1px solid #e5e7eb;border-radius:8px;font-size:14px}' +

            '.remarks-section{margin-bottom:100px}' +
            '.remarks-section label{display:block;font-size:14px;font-weight:600;color:#1a365d;margin-bottom:8px}' +
            '.remarks-input{width:100%;padding:14px;border:1px solid #e5e7eb;border-radius:12px;font-size:14px;resize:none;min-height:100px}' +

            '.qc-nav{position:fixed;bottom:0;left:0;right:0;display:flex;gap:12px;padding:16px;background:#fff;border-top:1px solid #e5e7eb;box-shadow:0 -4px 12px rgba(0,0,0,.05)}' +
            '.nav-btn{flex:1;padding:16px;border-radius:12px;border:none;font-size:16px;font-weight:600;text-align:center;text-decoration:none;cursor:pointer}' +
            '.nav-btn.back{background:#e5e7eb;color:#374151}' +
            '.nav-btn.next{background:#2563eb;color:#fff}' +
            '.nav-btn.complete{background:#059669;color:#fff}' +

            // Summary
            '.summary-header{text-align:center;margin-bottom:24px}' +
            '.summary-header h1{font-size:22px;color:#1a365d;margin-bottom:8px}' +
            '.summary-header p{color:#6b7280}' +
            '.summary-stats{display:flex;gap:12px;margin-bottom:20px}' +
            '.summary-stats .stat{flex:1;padding:20px;border-radius:12px;text-align:center}' +
            '.stat.pass{background:#d1fae5}' +
            '.stat.fail{background:#fee2e2}' +
            '.stat.total{background:#e5e7eb}' +
            '.stat-num{display:block;font-size:32px;font-weight:700}' +
            '.stat.pass .stat-num{color:#059669}' +
            '.stat.fail .stat-num{color:#dc2626}' +
            '.stat.total .stat-num{color:#374151}' +
            '.stat-label{font-size:13px;color:#6b7280}' +
            '.summary-lines{margin-bottom:20px}' +
            '.summary-line{display:flex;align-items:center;background:#fff;padding:14px 16px;border-radius:12px;margin-bottom:8px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.summary-line.pass{border-left:4px solid #059669}' +
            '.summary-line.fail{border-left:4px solid #dc2626}' +
            '.summary-line.pending{border-left:4px solid #f59e0b}' +
            '.line-icon{width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:16px;margin-right:12px}' +
            '.summary-line.pass .line-icon{background:#d1fae5;color:#059669}' +
            '.summary-line.fail .line-icon{background:#fee2e2;color:#dc2626}' +
            '.summary-line.pending .line-icon{background:#fef3c7;color:#d97706}' +
            '.line-info{flex:1}' +
            '.line-num{display:block;font-size:14px;font-weight:600;color:#1a365d}' +
            '.line-item{font-size:13px;color:#6b7280}' +
            '.edit-link{color:#2563eb;font-size:14px;text-decoration:none;font-weight:500}' +

            // Result Page
            '.result-page{text-align:center;padding:40px 20px;border-radius:16px;margin-bottom:20px}' +
            '.result-page.pass{background:linear-gradient(135deg,#059669,#10b981)}' +
            '.result-page.fail{background:linear-gradient(135deg,#dc2626,#ef4444)}' +
            '.result-page.partial{background:linear-gradient(135deg,#d97706,#f59e0b)}' +
            '.result-icon{font-size:48px;color:#fff;margin-bottom:12px}' +
            '.result-text{font-size:32px;font-weight:700;color:#fff}' +
            '.result-qc{font-size:16px;color:rgba(255,255,255,.9);margin-top:8px}' +
            '.result-details{background:#fff;border-radius:12px;padding:16px;margin-bottom:16px}' +
            '.result-details .detail-row{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #f3f4f6}' +
            '.result-details .detail-row:last-child{border-bottom:none}' +
            '.success{color:#059669}' +
            '.danger{color:#dc2626}' +
            '.remarks-card{background:#fff;border-radius:12px;padding:16px;margin-bottom:16px}' +
            '.remarks-label{font-size:12px;color:#6b7280;margin-bottom:8px}' +
            '.remarks-text{color:#1a365d}' +
            '.action-buttons{display:flex;flex-direction:column;gap:12px}' +

            // Success Page
            '.success-page{text-align:center;padding:20px}' +
            '.success-icon{width:80px;height:80px;background:#d1fae5;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:40px;margin:0 auto 20px}' +
            '.success-page h1{font-size:24px;color:#1a365d;margin-bottom:16px}' +
            '.success-details{background:#fff;border-radius:12px;padding:20px;margin-bottom:24px;text-align:left}' +
            '.success-number{font-size:20px;font-weight:700;color:#059669;text-align:center;margin-bottom:16px}' +
            '.success-info p{margin:8px 0;font-size:14px;color:#374151}' +
            '.success-badge{display:inline-block;padding:8px 16px;border-radius:20px;font-size:14px;font-weight:600;margin-top:12px}' +
            '.success-badge.success{background:#d1fae5;color:#059669}' +
            '.success-badge.warning{background:#fef3c7;color:#d97706}' +
            '.next-actions{display:flex;flex-direction:column;gap:12px}' +
            '.next-label{font-size:14px;color:#6b7280;margin-bottom:8px}' +

            // Put-Away Styles
            '.putaway-complete-badge{background:#d1fae5;color:#059669;padding:14px;border-radius:12px;text-align:center;font-weight:600;margin-bottom:12px}' +
            '.putaway-info{background:#fef3c7;color:#92400e;padding:14px;border-radius:12px;margin-bottom:16px;text-align:center}' +
            '.putaway-list{display:flex;flex-direction:column;gap:12px}' +
            '.putaway-card{display:flex;align-items:center;background:#fff;border-radius:12px;padding:16px;text-decoration:none;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.putaway-card:active{background:#f9fafb}' +
            '.putaway-line-num{background:#e5e7eb;color:#374151;padding:8px 12px;border-radius:8px;font-size:14px;font-weight:600;margin-right:12px}' +
            '.putaway-main{flex:1}' +
            '.putaway-item{font-size:15px;font-weight:600;color:#1a365d}' +
            '.putaway-qty{font-size:13px;color:#374151;margin-top:4px}' +
            '.putaway-from{font-size:12px;color:#6b7280;margin-top:4px}' +
            '.putaway-arrow{color:#2563eb;font-size:20px;font-weight:bold}' +
            '.storage-bin-section{margin-bottom:100px}' +
            '.storage-bin-section label{display:block;font-size:16px;color:#1a365d;margin-bottom:12px;font-weight:600}' +
            '.no-bins-warning{background:#fee2e2;color:#dc2626;padding:16px;border-radius:12px;text-align:center}' +

            // Responsive
            '@media(min-width:768px){' +
            '.main-content{padding-top:80px;max-width:700px}' +
            '.modules-grid{grid-template-columns:repeat(2,1fr)}' +
            '.location-grid{grid-template-columns:repeat(3,1fr)}' +
            '}' +

            // Camera Modal Styles
            '.camera-modal{display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.9);z-index:2000;align-items:center;justify-content:center}' +
            '.camera-modal-content{background:#1a1a1a;width:100%;max-width:500px;border-radius:16px;overflow:hidden;margin:20px}' +
            '.camera-header{display:flex;justify-content:space-between;align-items:center;padding:16px;border-bottom:1px solid #333}' +
            '.camera-title{color:#fff;font-size:18px;font-weight:600}' +
            '.camera-close{background:none;border:none;color:#fff;font-size:28px;cursor:pointer;padding:0;line-height:1}' +
            '.camera-body{position:relative;background:#000;min-height:300px}' +
            '.camera-body video{width:100%;display:block}' +
            '.camera-overlay{position:absolute;top:0;left:0;right:0;bottom:0;pointer-events:none;display:flex;align-items:center;justify-content:center}' +
            '.scan-region{width:80%;height:100px;border:2px solid #00ff00;border-radius:8px;box-shadow:0 0 0 9999px rgba(0,0,0,0.5)}' +
            '.camera-feedback{position:absolute;bottom:20px;left:0;right:0;text-align:center;color:#fff;font-size:14px;padding:8px;background:rgba(0,0,0,0.7)}' +
            '.camera-footer{display:flex;gap:10px;padding:16px;background:#1a1a1a}' +
            '.camera-btn-option{flex:1;padding:12px;border-radius:8px;border:1px solid #444;background:#333;color:#fff;font-size:14px;cursor:pointer}' +
            '.camera-btn-option.active{background:#2563eb;border-color:#2563eb}' +
            '.gallery-input-container{padding:20px;text-align:center}' +
            '.gallery-input-container input[type=file]{display:block;margin:0 auto}' +

            '</style>';
        }

        return {onRequest: onRequest};
    });
