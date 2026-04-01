/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 */
/**
 * WMS Picking Suitelet - Search Builder & Wave Creation
 * Script ID: customscript_wms_picking_sl
 * Deploy ID: customdeploy_wms_picking_sl
 */
define(['N/search', 'N/record', 'N/runtime', 'N/url', 'N/cache', 'N/log', 'N/task', 'N/file', 'N/format', 'N/email', './wms_picking_utils'],
    function(search, record, runtime, url, cache, log, task, file, format, email, pickingUtils) {

        // Cache Configuration
        var CACHE_NAME = 'WMS_PICKING_CACHE';
        var GLOBAL_CACHE_NAME = 'WMS_GLOBAL'; // Shared across all WMS modules
        var CACHE_TTL = 28800; // 8 hours
        var PAGE_SIZE = 50;
        var LARGE_WAVE_THRESHOLD = 200; // Use Map/Reduce if more than this many lines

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

        function onRequest(context) {
            var request = context.request;
            var response = context.response;
            var params = request.parameters;
            var action = params.action || 'landing';

            try {
                log.debug('onRequest', 'Action: ' + action + ', Method: ' + request.method);

                switch(action) {
                    case 'landing':
                        renderLandingPage(response, params);
                        break;
                    case 'filters':
                        renderFilterPage(response, params);
                        break;
                    case 'search':
                        if (request.method === 'POST') {
                            processSearch(request, response);
                        } else {
                            renderResults(response, params);
                        }
                        break;
                    case 'results':
                        renderResults(response, params);
                        break;
                    case 'get_customers':
                        getCustomersJson(response, params);
                        break;
                    case 'get_items':
                        getItemsJson(response, params);
                        break;
                    case 'create_wave':
                        if (request.method === 'POST') {
                            createWave(request, response);
                        } else {
                            // Redirect to landing page instead of filters
                            response.write('<script>alert("Invalid request. Please use the Create Batch button.");window.location.href="' + getSuiteletUrl('landing') + '";</script>');
                        }
                        break;
                    case 'check_progress':
                        checkWaveProgress(response, params);
                        break;
                    case 'loading':
                        renderLoadingPage(response, params);
                        break;
                    case 'batch_created':
                        renderBatchCreatedPage(response, params);
                        break;
                    case 'batch_list':
                        renderBatchListPage(response, params);
                        break;
                    case 'release_batch':
                        if (request.method === 'POST') {
                            releaseBatch(request, response);
                        } else {
                            renderReleaseBatchPage(response, params);
                        }
                        break;
                    case 'assign_picker':
                        renderAssignPickerPage(response, params);
                        break;
                    case 'do_assign':
                        if (request.method === 'POST') {
                            doAssignPicker(request, response);
                        }
                        break;
                    case 'mr_processing':
                        renderMRProcessingPage(response, params);
                        break;
                    case 'check_mr_status':
                        checkMRTaskStatus(response, params);
                        break;
                    case 'picking':
                        renderPickingScreen(response, params);
                        break;
                    case 'pick_order':
                        renderPickOrderScreen(response, params);
                        break;
                    case 'confirm_pick':
                        if (request.method === 'POST') {
                            confirmPick(request, response);
                        }
                        break;
                    case 'complete_order':
                        if (request.method === 'POST') {
                            completeOrder(request, response);
                        }
                        break;
                    case 'complete_batch':
                        completeBatch(response, params);
                        break;
                    case 'cancel_task':
                        if (request.method === 'POST') {
                            cancelPickTask(request, response);
                        }
                        break;
                    // ===== NEW PICKING WORKFLOW =====
                    case 'start_picking':
                        renderStartPickingPage(response, params);
                        break;
                    case 'pick_item':
                        renderPickItemPage(response, params);
                        break;
                    case 'process_pick':
                        if (request.method === 'POST') {
                            processPickItem(request, response);
                        }
                        break;
                    case 'select_carton':
                        renderSelectCartonPage(response, params);
                        break;
                    case 'process_carton':
                        if (request.method === 'POST') {
                            processCartonSelection(request, response);
                        }
                        break;
                    case 'create_if':
                        renderCreateIFPage(response, params);
                        break;
                    case 'process_if':
                        if (request.method === 'POST') {
                            processCreateIF(request, response);
                        }
                        break;
                    case 'process_create_if':
                        if (request.method === 'POST') {
                            processCreateIFFromSummary(request, response);
                        }
                        break;
                    case 'view_batch':
                        renderViewBatchPage(response, params);
                        break;
                    case 'get_bins_for_item':
                        getBinsForItemJson(response, params);
                        break;
                    case 'get_serials_for_item':
                        getSerialsForItemJson(response, params);
                        break;
                    case 'validate_bin':
                        validateBinJson(response, params);
                        break;
                    case 'validate_serial':
                        validateSerialJson(response, params);
                        break;
                    case 'get_cartons':
                        getCartonsJson(response, params);
                        break;
                    case 'create_carton':
                        if (request.method === 'POST') {
                            createCartonJson(request, response);
                        }
                        break;
                    case 'save_picked_items':
                        if (request.method === 'POST') {
                            savePickedItemsJson(request, response);
                        }
                        break;
                    case 'get_picked_items':
                        getPickedItemsJson(response, params);
                        break;
                    case 'validate_batch':
                        validateBatchJson(response, params);
                        break;
                    case 'validate_so':
                        validateSOJson(response, params);
                        break;
                    case 'fulfillment_processing':
                        renderFulfillmentProcessingPage(response, params);
                        break;
                    case 'check_fulfillment_status':
                        checkFulfillmentStatus(response, params);
                        break;
                    case 'pick_task_report':
                        renderPickTaskReportPage(response, params);
                        break;
                    case 'cancel_tasks':
                        if (request.method === 'POST') {
                            processCancelTasks(request, response);
                        }
                        break;
                    case 'reverse_pick':
                        renderReversePickPage(response, params);
                        break;
                    case 'reverse_pick_detail':
                        renderReversePickDetailPage(response, params);
                        break;
                    case 'process_reverse_pick':
                        processReversePick(request, response);
                        break;
                    case 'check_reverse_pick_status':
                        checkMRStatus(response, params);
                        break;
                    default:
                        renderLandingPage(response, params);
                }
            } catch(e) {
                log.error('Picking Suitelet Error', e);
                response.write(getHeader('Error', true) +
                    '<div class="error-page"><div class="error-icon">⚠️</div>' +
                    '<h2>Something went wrong</h2><p>' + e.message + '</p>' +
                    '<a href="' + getWMSHomeUrl() + '" class="btn btn-primary">Back to Home</a></div>' +
                    getFooter());
            }
        }

        // ==================== LANDING PAGE ====================

        function renderLandingPage(response, params) {
            // Use centralized location handling
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;

            // Store picking location in session for persistence (like receiving module)
            if (locationId) {
                setSession('picking_location', {
                    id: locationId,
                    name: locationName,
                    timestamp: new Date().getTime()
                });
                // Also set global location for cross-module persistence
                setGlobalLocation(locationId, locationName);
            }

            // Get dashboard stats
            var stats = pickingUtils.getPickingDashboardStats(locationId);

            var html = getHeader('Picking', true);

            // Location Header
            html += '<div class="location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-name">' + locationName + '</span>';
            if (locationId) {
                html += '<span class="location-locked" style="background:#10b981;color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;margin-left:8px;">Locked</span>';
            }
            html += '</div>';
            html += '<a href="' + getShippingSuiteletUrl('dashboard') + '" class="change-btn" style="color:#3b82f6;text-decoration:none;font-size:14px;">Change Location</a>';
            html += '</div>';

            // Page Title
            html += '<div class="page-header">';
            html += '<h1>Picking Module</h1>';
            html += '<p>Manage batches and picking operations</p>';
            html += '</div>';

            // Dashboard Stats
            html += '<div class="dashboard-stats">';
            html += '<div class="stat-card">';
            html += '<div class="stat-icon pending">⏳</div>';
            html += '<div class="stat-value">' + stats.pendingBatches + '</div>';
            html += '<div class="stat-label">Pending Batches</div>';
            html += '</div>';
            html += '<div class="stat-card">';
            html += '<div class="stat-icon released">📦</div>';
            html += '<div class="stat-value">' + stats.releasedBatches + '</div>';
            html += '<div class="stat-label">Ready to Pick</div>';
            html += '</div>';
            html += '<div class="stat-card">';
            html += '<div class="stat-icon progress">🔄</div>';
            html += '<div class="stat-value">' + stats.inProgressTasks + '</div>';
            html += '<div class="stat-label">Tasks In Progress</div>';
            html += '</div>';
            html += '<div class="stat-card">';
            html += '<div class="stat-icon completed">✅</div>';
            html += '<div class="stat-value">' + stats.completedToday + '</div>';
            html += '<div class="stat-label">Completed Today</div>';
            html += '</div>';
            html += '</div>';

            // 4 Widgets
            html += '<div class="widget-grid">';

            // Widget 1: Create Batch
            html += '<a href="' + getSuiteletUrl('filters', {location_id: locationId, location_name: locationName}) + '" class="widget-card">';
            html += '<div class="widget-icon">📋</div>';
            html += '<div class="widget-content">';
            html += '<h3>Create Batch</h3>';
            html += '<p>Search orders and create picking batches</p>';
            html += '</div>';
            html += '<div class="widget-arrow">→</div>';
            html += '</a>';

            // Widget 2: Start Picking
            html += '<a href="' + getSuiteletUrl('start_picking', {location_id: locationId, location_name: locationName}) + '" class="widget-card">';
            html += '<div class="widget-icon">📦</div>';
            html += '<div class="widget-content">';
            html += '<h3>Start Picking</h3>';
            html += '<p>Scan batch or select from released batches</p>';
            html += '<span class="widget-badge">' + stats.releasedBatches + ' ready</span>';
            html += '</div>';
            html += '<div class="widget-arrow">→</div>';
            html += '</a>';

            // Widget 3: Release Batch
            html += '<a href="' + getSuiteletUrl('release_batch', {location_id: locationId, location_name: locationName}) + '" class="widget-card">';
            html += '<div class="widget-icon">✅</div>';
            html += '<div class="widget-content">';
            html += '<h3>Release Batch</h3>';
            html += '<p>Release pending batches for picking</p>';
            html += '<span class="widget-badge">' + stats.pendingBatches + ' pending</span>';
            html += '</div>';
            html += '<div class="widget-arrow">→</div>';
            html += '</a>';

            // Widget 4: Assign Picker
            html += '<a href="' + getSuiteletUrl('assign_picker', {location_id: locationId, location_name: locationName}) + '" class="widget-card">';
            html += '<div class="widget-icon">👥</div>';
            html += '<div class="widget-content">';
            html += '<h3>Assign Picker</h3>';
            html += '<p>Assign employees to pick tasks</p>';
            html += '<span class="widget-badge">' + stats.unassignedTasks + ' unassigned</span>';
            html += '</div>';
            html += '<div class="widget-arrow">→</div>';
            html += '</a>';

            // Widget 5: Pick Task Report
            html += '<a href="' + getSuiteletUrl('pick_task_report', {location_id: locationId, location_name: locationName}) + '" class="widget-card">';
            html += '<div class="widget-icon">📊</div>';
            html += '<div class="widget-content">';
            html += '<h3>Pick Task Report</h3>';
            html += '<p>View detailed pick task report by SO</p>';
            html += '</div>';
            html += '<div class="widget-arrow">→</div>';
            html += '</a>';

            // Widget 6: Reverse Pick
            html += '<a href="' + getSuiteletUrl('reverse_pick', {location_id: locationId, location_name: locationName}) + '" class="widget-card">';
            html += '<div class="widget-icon">↩️</div>';
            html += '<div class="widget-content">';
            html += '<h3>Reverse Pick</h3>';
            html += '<p>Reverse item fulfillments</p>';
            html += '</div>';
            html += '<div class="widget-arrow">→</div>';
            html += '</a>';

            html += '</div>'; // widget-grid

            // Recent Activity Section - Centered
            html += '<div class="recent-section">';
            html += '<div class="section-header">';
            html += '<h2>Recent Batches</h2>';
            html += '<a href="' + getSuiteletUrl('batch_list', {location_id: locationId, location_name: locationName}) + '" class="view-all-link">View All →</a>';
            html += '</div>';
            html += renderRecentBatches(locationId, locationName);
            html += '</div>';

            // Add landing page styles
            html += getLandingPageStyles();

            html += getFooter();
            response.write(html);
        }

        /**
         * Render recent batches for landing page
         */
        function renderRecentBatches(locationId, locationName) {
            var html = '<div class="recent-batches">';

            try {
                var filters = [
                    ['custrecord_wpb_status', 'noneof', ['3', '4']] // Not Completed/Cancelled
                ];

                if (locationId) {
                    filters.push('AND');
                    filters.push(['custrecord_wpb_location', 'anyof', locationId]);
                }

                var batchSearch = search.create({
                    type: 'customrecord_wms_pick_batch',
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'created', sort: search.Sort.DESC}),
                        'custrecord_wpb_batch_number',
                        'custrecord_wpb_status',
                        'custrecord_wpb_total_lines',
                        'custrecord_wpb_total_qty',
                        'custrecord_wpb_picking_type'
                    ]
                });

                var results = batchSearch.run().getRange({start: 0, end: 5});

                if (results.length === 0) {
                    html += '<div class="empty-state-small">';
                    html += '<p>No active batches. Create a batch to get started.</p>';
                    html += '</div>';
                } else {
                    html += '<table class="simple-table">';
                    html += '<thead><tr><th>Batch #</th><th>Status</th><th>Lines</th><th>Qty</th><th>Action</th></tr></thead>';
                    html += '<tbody>';

                    results.forEach(function(result) {
                        var batchId = result.id;
                        var batchNum = result.getValue('custrecord_wpb_batch_number');
                        var status = result.getValue('custrecord_wpb_status');
                        var statusText = getBatchStatusText(status);
                        var statusClass = getBatchStatusClass(status);
                        var lines = result.getValue('custrecord_wpb_total_lines') || 0;
                        var qty = result.getValue('custrecord_wpb_total_qty') || 0;

                        html += '<tr>';
                        html += '<td><strong>' + batchNum + '</strong></td>';
                        html += '<td><span class="status-badge ' + statusClass + '">' + statusText + '</span></td>';
                        html += '<td>' + lines + '</td>';
                        html += '<td>' + qty + '</td>';
                        html += '<td>';
                        if (status == '1') {
                            html += '<a href="' + getSuiteletUrl('release_batch', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn-small btn-release">Release</a>';
                        } else if (status == '103') {
                            html += '<a href="' + getSuiteletUrl('picking', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn-small btn-pick">Pick</a>';
                        } else {
                            html += '<a href="' + getSuiteletUrl('picking', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn-small">View</a>';
                        }
                        html += '</td>';
                        html += '</tr>';
                    });

                    html += '</tbody></table>';
                }

            } catch(e) {
                log.error('Error rendering recent batches', e);
                html += '<p>Error loading batches.</p>';
            }

            html += '</div>';
            return html;
        }

        function getBatchStatusText(status) {
            var statusMap = {
                '1': 'Pending',
                '103': 'Released',
                '102': 'Processing',
                '2': 'In Progress',
                '3': 'Completed',
                '4': 'Cancelled'
            };
            return statusMap[status] || 'Unknown';
        }

        function getBatchStatusClass(status) {
            var classMap = {
                '1': 'status-pending',
                '103': 'status-released',
                '102': 'status-inprogress',
                '2': 'status-inprogress',
                '3': 'status-completed',
                '4': 'status-cancelled'
            };
            return classMap[status] || '';
        }

        function getLandingPageStyles() {
            return '<style>' +
                '.dashboard-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin-bottom: 25px; }' +
                '.stat-card { background: #fff; border-radius: 12px; padding: 20px; text-align: center; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }' +
                '.stat-icon { font-size: 28px; margin-bottom: 8px; }' +
                '.stat-icon.pending { color: #f59e0b; }' +
                '.stat-icon.released { color: #3b82f6; }' +
                '.stat-icon.progress { color: #8b5cf6; }' +
                '.stat-icon.completed { color: #10b981; }' +
                '.stat-value { font-size: 32px; font-weight: 700; color: #1e293b; }' +
                '.stat-label { font-size: 12px; color: #64748b; margin-top: 4px; }' +
                '.widget-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 15px; margin-bottom: 30px; }' +
                '.widget-card { display: flex; align-items: center; background: #fff; border-radius: 12px; padding: 20px; text-decoration: none; color: inherit; box-shadow: 0 2px 8px rgba(0,0,0,0.08); transition: all 0.2s; }' +
                '.widget-card:hover { transform: translateY(-2px); box-shadow: 0 4px 16px rgba(0,0,0,0.12); }' +
                '.widget-icon { font-size: 40px; margin-right: 15px; }' +
                '.widget-content { flex: 1; }' +
                '.widget-content h3 { margin: 0 0 5px 0; font-size: 18px; color: #1e293b; }' +
                '.widget-content p { margin: 0; font-size: 13px; color: #64748b; }' +
                '.widget-badge { display: inline-block; background: #e0f2fe; color: #0369a1; padding: 3px 8px; border-radius: 12px; font-size: 11px; margin-top: 8px; }' +
                '.widget-arrow { font-size: 24px; color: #94a3b8; }' +
                '.recent-section { max-width: 800px; margin: 0 auto; }' +
                '.section-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px; }' +
                '.section-header h2 { margin: 0; font-size: 18px; color: #1e293b; }' +
                '.view-all-link { font-size: 14px; color: #3b82f6; text-decoration: none; }' +
                '.view-all-link:hover { text-decoration: underline; }' +
                '.recent-batches { background: #fff; border-radius: 12px; padding: 20px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }' +
                '.simple-table { width: 100%; border-collapse: collapse; }' +
                '.simple-table th, .simple-table td { padding: 12px 15px; text-align: left; border-bottom: 1px solid #e2e8f0; }' +
                '.simple-table th { font-size: 11px; color: #64748b; font-weight: 600; text-transform: uppercase; background: #f8fafc; }' +
                '.simple-table tbody tr:hover { background: #f8fafc; }' +
                '.simple-table tbody tr:last-child td { border-bottom: none; }' +
                '.status-badge { display: inline-block; padding: 4px 10px; border-radius: 12px; font-size: 12px; font-weight: 500; }' +
                '.status-pending { background: #fef3c7; color: #92400e; }' +
                '.status-released { background: #dbeafe; color: #1e40af; }' +
                '.status-processing { background: #e0e7ff; color: #4338ca; }' +
                '.status-progress { background: #ede9fe; color: #6d28d9; }' +
                '.status-completed { background: #d1fae5; color: #065f46; }' +
                '.status-cancelled { background: #fee2e2; color: #991b1b; }' +
                '.btn-small { display: inline-block; padding: 6px 14px; border-radius: 6px; font-size: 12px; text-decoration: none; background: #f1f5f9; color: #475569; transition: all 0.2s; }' +
                '.btn-small:hover { background: #e2e8f0; }' +
                '.btn-small.btn-release { background: #dbeafe; color: #1e40af; }' +
                '.btn-small.btn-release:hover { background: #bfdbfe; }' +
                '.btn-small.btn-pick { background: #d1fae5; color: #065f46; }' +
                '.btn-small.btn-pick:hover { background: #a7f3d0; }' +
                '.empty-state-small { text-align: center; padding: 30px 20px; color: #64748b; }' +
                '@media (max-width: 768px) {' +
                '  .dashboard-stats { grid-template-columns: repeat(2, 1fr); }' +
                '  .widget-grid { grid-template-columns: 1fr; }' +
                '  .stat-value { font-size: 24px; }' +
                '  .simple-table th, .simple-table td { padding: 10px 8px; font-size: 13px; }' +
                '}' +
                '</style>';
        }

        // ==================== BATCH CREATED PAGE ====================

        function renderBatchCreatedPage(response, params) {
            var batchId = params.batch_id;

            if (!batchId) {
                response.write('<script>window.location.href="' + getSuiteletUrl('landing') + '";</script>');
                return;
            }

            // Get batch details
            var batchData = search.lookupFields({
                type: 'customrecord_wms_pick_batch',
                id: batchId,
                columns: ['custrecord_wpb_batch_number', 'custrecord_wpb_total_lines', 'custrecord_wpb_total_qty', 'custrecord_wpb_status']
            });

            var html = getHeader('Batch Created', true);

            html += '<div class="success-page">';
            html += '<div class="success-icon">✅</div>';
            html += '<h1>Batch Created Successfully!</h1>';
            html += '<div class="batch-summary">';
            html += '<div class="summary-item"><span class="label">Batch Number:</span><span class="value">' + batchData.custrecord_wpb_batch_number + '</span></div>';
            html += '<div class="summary-item"><span class="label">Total Lines:</span><span class="value">' + batchData.custrecord_wpb_total_lines + '</span></div>';
            html += '<div class="summary-item"><span class="label">Total Quantity:</span><span class="value">' + batchData.custrecord_wpb_total_qty + '</span></div>';
            html += '<div class="summary-item"><span class="label">Status:</span><span class="value status-badge status-pending">Pending</span></div>';
            html += '</div>';

            html += '<div class="action-buttons">';
            html += '<form method="POST" action="' + getSuiteletUrl('release_batch') + '" style="display:inline;">';
            html += '<input type="hidden" name="batch_id" value="' + batchId + '">';
            html += '<input type="hidden" name="redirect_to" value="picking">';
            html += '<button type="submit" class="btn btn-primary btn-lg">Release & Start Picking</button>';
            html += '</form>';
            html += '<a href="' + getSuiteletUrl('batch_list') + '" class="btn btn-secondary btn-lg">Go to Batch List</a>';
            html += '<a href="' + getSuiteletUrl('filters') + '" class="btn btn-outline btn-lg">Create Another Batch</a>';
            html += '</div>';
            html += '</div>';

            html += getBatchCreatedStyles();
            html += getFooter();
            response.write(html);
        }

        function getBatchCreatedStyles() {
            return '<style>' +
                '.success-page { text-align: center; padding: 40px 20px; }' +
                '.success-icon { font-size: 80px; margin-bottom: 20px; }' +
                '.success-page h1 { margin: 0 0 30px 0; color: #065f46; font-size: 28px; }' +
                '.batch-summary { background: #fff; border-radius: 12px; padding: 25px; max-width: 400px; margin: 0 auto 30px auto; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }' +
                '.summary-item { display: flex; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid #e2e8f0; }' +
                '.summary-item:last-child { border-bottom: none; }' +
                '.summary-item .label { color: #64748b; }' +
                '.summary-item .value { font-weight: 600; color: #1e293b; }' +
                '.action-buttons { display: flex; flex-direction: column; gap: 12px; max-width: 350px; margin: 0 auto; }' +
                '.btn-lg { padding: 16px 24px; font-size: 16px; border-radius: 10px; }' +
                '.btn-outline { background: transparent; border: 2px solid #cbd5e1; color: #475569; }' +
                '</style>';
        }

        // ==================== BATCH LIST PAGE ====================

        function renderBatchListPage(response, params) {
            var statusFilter = params.status || '';
            var page = parseInt(params.page) || 1;
            var pageSize = 12;

            // Use centralized location handling
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;

            var html = getHeader('Batch List', true);

            // Centered content wrapper
            html += '<div class="page-content">';

            // Location Bar
            html += '<div class="location-bar" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#f8fafc;border-radius:8px;margin-bottom:16px;">';
            html += '<div style="display:flex;align-items:center;gap:8px;">';
            html += '<span>📍</span>';
            html += '<span style="font-weight:600;">' + locationName + '</span>';
            if (locationId) {
                html += '<span style="background:#10b981;color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;">Locked</span>';
            }
            html += '</div>';
            html += '<a href="' + getShippingSuiteletUrl('dashboard') + '" style="color:#3b82f6;text-decoration:none;font-size:14px;">Change</a>';
            html += '</div>';

            // Header
            html += '<div class="page-header">';
            html += '<div class="header-left">';
            html += '<a href="' + getSuiteletUrl('landing', {location_id: locationId, location_name: locationName}) + '" class="back-btn">← Back</a>';
            html += '<h1>' + (statusFilter === 'released' ? 'Ready to Pick' : 'All Batches') + '</h1>';
            html += '</div>';
            html += '</div>';

            // ==================== SCAN SECTION ====================
            html += '<div class="scan-section" style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:20px;">';
            html += '<div style="display:flex;gap:12px;flex-wrap:wrap;">';

            // Scan Batch
            html += '<div style="flex:1;min-width:200px;">';
            html += '<label style="display:block;font-size:12px;font-weight:600;color:#64748b;margin-bottom:4px;">SCAN BATCH</label>';
            html += '<div style="display:flex;gap:8px;">';
            html += '<input type="text" id="batchScanInput" placeholder="Batch number..." style="flex:1;padding:10px 12px;border:2px solid #e5e7eb;border-radius:8px;font-size:14px;" autocomplete="off">';
            html += '<button type="button" onclick="openBatchScanner()" style="padding:10px 14px;background:#3b82f6;color:#fff;border:none;border-radius:8px;cursor:pointer;">📷</button>';
            html += '</div>';
            html += '</div>';

            // Scan SO
            html += '<div style="flex:1;min-width:200px;">';
            html += '<label style="display:block;font-size:12px;font-weight:600;color:#64748b;margin-bottom:4px;">SCAN SO NUMBER</label>';
            html += '<div style="display:flex;gap:8px;">';
            html += '<input type="text" id="soScanInput" placeholder="SO number..." style="flex:1;padding:10px 12px;border:2px solid #e5e7eb;border-radius:8px;font-size:14px;" autocomplete="off">';
            html += '<button type="button" onclick="openSOScanner()" style="padding:10px 14px;background:#8b5cf6;color:#fff;border:none;border-radius:8px;cursor:pointer;">📷</button>';
            html += '</div>';
            html += '</div>';

            html += '</div>';
            html += '<div id="scanFeedback" style="margin-top:8px;font-size:14px;"></div>';
            html += '</div>';

            // Filters
            html += '<div class="filter-bar">';
            html += '<a href="' + getSuiteletUrl('batch_list', {location_id: locationId, location_name: locationName}) + '" class="filter-chip ' + (!statusFilter ? 'active' : '') + '">All</a>';
            html += '<a href="' + getSuiteletUrl('batch_list', {status: 'pending', location_id: locationId, location_name: locationName}) + '" class="filter-chip ' + (statusFilter === 'pending' ? 'active' : '') + '">Pending</a>';
            html += '<a href="' + getSuiteletUrl('batch_list', {status: 'released', location_id: locationId, location_name: locationName}) + '" class="filter-chip ' + (statusFilter === 'released' ? 'active' : '') + '">Released</a>';
            html += '<a href="' + getSuiteletUrl('batch_list', {status: 'progress', location_id: locationId, location_name: locationName}) + '" class="filter-chip ' + (statusFilter === 'progress' ? 'active' : '') + '">In Progress</a>';
            html += '<a href="' + getSuiteletUrl('batch_list', {status: 'completed', location_id: locationId, location_name: locationName}) + '" class="filter-chip ' + (statusFilter === 'completed' ? 'active' : '') + '">Completed</a>';
            html += '</div>';

            // Build search filters
            var filters = [];
            if (statusFilter === 'pending') {
                filters.push(['custrecord_wpb_status', 'is', '1']);
            } else if (statusFilter === 'released') {
                filters.push(['custrecord_wpb_status', 'is', '103']);
            } else if (statusFilter === 'progress') {
                filters.push(['custrecord_wpb_status', 'is', '2']);
            } else if (statusFilter === 'completed') {
                filters.push(['custrecord_wpb_status', 'is', '3']);
            } else {
                // All - exclude only cancelled
                filters.push(['custrecord_wpb_status', 'noneof', ['4']]);
            }

            if (locationId) {
                filters.push('AND');
                filters.push(['custrecord_wpb_location', 'anyof', locationId]);
            }

            var batchSearch = search.create({
                type: 'customrecord_wms_pick_batch',
                filters: filters,
                columns: [
                    search.createColumn({name: 'created', sort: search.Sort.DESC}),
                    'custrecord_wpb_batch_number',
                    'custrecord_wpb_status',
                    'custrecord_wpb_total_lines',
                    'custrecord_wpb_total_qty',
                    'custrecord_wpb_location',
                    'custrecord_wpb_picking_type',
                    'custrecord_wpb_created_by'
                ]
            });

            // Get total count for pagination
            var allResults = [];
            var searchResults = batchSearch.run();
            var resultSlice;
            var searchIndex = 0;
            do {
                resultSlice = searchResults.getRange({start: searchIndex, end: searchIndex + 1000});
                allResults = allResults.concat(resultSlice);
                searchIndex += 1000;
            } while (resultSlice.length === 1000 && searchIndex < 4000);

            var totalCount = allResults.length;
            var totalPages = Math.ceil(totalCount / pageSize);
            var startIndex = (page - 1) * pageSize;
            var endIndex = Math.min(startIndex + pageSize, totalCount);
            var results = allResults.slice(startIndex, endIndex);

            // Count info
            html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">';
            html += '<div style="color:#64748b;font-size:14px;">Showing ' + (totalCount > 0 ? startIndex + 1 : 0) + '-' + endIndex + ' of ' + totalCount + ' batches</div>';
            html += '</div>';

            if (results.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">📭</div>';
                html += '<h2>No Batches Found</h2>';
                html += '<p>No batches match the selected filter.</p>';
                html += '<a href="' + getSuiteletUrl('filters') + '" class="btn btn-primary">Create Batch</a>';
                html += '</div>';
            } else {
                html += '<div class="batch-grid">';

                results.forEach(function(result) {
                    var batchId = result.id;
                    var batchNum = result.getValue('custrecord_wpb_batch_number');
                    var status = result.getValue('custrecord_wpb_status');
                    var statusText = getBatchStatusText(status);
                    var statusClass = getBatchStatusClass(status);
                    var lines = result.getValue('custrecord_wpb_total_lines') || 0;
                    var qty = result.getValue('custrecord_wpb_total_qty') || 0;
                    var batchLocation = result.getText('custrecord_wpb_location') || '';
                    var pickingType = result.getText('custrecord_wpb_picking_type') || 'Single Order';
                    var createdBy = result.getText('custrecord_wpb_created_by') || '';
                    var created = result.getValue('created') || '';

                    // Get pick task count for this batch
                    var taskStats = pickingUtils.getBatchTaskStats(batchId);

                    // Determine card status class
                    var cardStatusClass = 'status-pending';
                    if (status == '103') cardStatusClass = 'status-released';
                    else if (status == '2') cardStatusClass = 'status-inprogress';
                    else if (status == '3') cardStatusClass = 'status-completed';

                    html += '<div class="batch-card ' + cardStatusClass + '">';
                    html += '<div class="batch-content">';
                    html += '<div class="batch-header">';
                    html += '<span class="batch-number">' + batchNum + '</span>';
                    html += '<span class="status-badge ' + cardStatusClass + '">' + statusText + '</span>';
                    html += '</div>';

                    // Batch Details
                    html += '<div class="batch-details">';
                    html += '<div class="detail-row"><span class="label">Orders:</span><span class="value">' + taskStats.orderCount + '</span></div>';
                    html += '<div class="detail-row"><span class="label">Lines:</span><span class="value">' + lines + '</span></div>';
                    html += '<div class="detail-row"><span class="label">Total Qty:</span><span class="value">' + qty + '</span></div>';
                    html += '<div class="detail-row"><span class="label">Type:</span><span class="value">' + pickingType + '</span></div>';
                    if (taskStats.pickedCount > 0 || taskStats.totalCount > 0) {
                        html += '<div class="detail-row"><span class="label">Progress:</span><span class="value">' + taskStats.pickedCount + '/' + taskStats.totalCount + ' tasks</span></div>';
                    }
                    if (createdBy) {
                        html += '<div class="detail-row"><span class="label">Created:</span><span class="value" style="font-size:12px;">' + createdBy + '</span></div>';
                    }
                    html += '</div>';

                    // SO List Preview
                    if (taskStats.soList && taskStats.soList.length > 0) {
                        html += '<div style="background:#f8fafc;border-radius:8px;padding:8px;margin-bottom:8px;">';
                        html += '<div style="font-size:11px;color:#64748b;margin-bottom:4px;">Sales Orders:</div>';
                        html += '<div style="display:flex;flex-wrap:wrap;gap:4px;">';
                        taskStats.soList.slice(0, 5).forEach(function(so) {
                            html += '<span style="background:#e0e7ff;color:#3730a3;padding:2px 6px;border-radius:4px;font-size:11px;cursor:pointer;" onclick="goToSO(' + so.id + ')">' + so.tranid + '</span>';
                        });
                        if (taskStats.soList.length > 5) {
                            html += '<span style="color:#64748b;font-size:11px;">+' + (taskStats.soList.length - 5) + ' more</span>';
                        }
                        html += '</div>';
                        html += '</div>';
                    }

                    // IF List Preview (show if any IFs created)
                    if (taskStats.ifList && taskStats.ifList.length > 0) {
                        html += '<div style="background:#ecfdf5;border-radius:8px;padding:8px;">';
                        html += '<div style="font-size:11px;color:#047857;margin-bottom:4px;">Item Fulfillments:</div>';
                        html += '<div style="display:flex;flex-wrap:wrap;gap:4px;">';
                        taskStats.ifList.slice(0, 5).forEach(function(ifRec) {
                            html += '<a href="/app/accounting/transactions/itemship.nl?id=' + ifRec.id + '" target="_blank" style="background:#d1fae5;color:#047857;padding:2px 6px;border-radius:4px;font-size:11px;text-decoration:none;">' + ifRec.tranid + '</a>';
                        });
                        if (taskStats.ifList.length > 5) {
                            html += '<span style="color:#047857;font-size:11px;">+' + (taskStats.ifList.length - 5) + ' more</span>';
                        }
                        html += '</div>';
                        html += '</div>';
                    }

                    html += '</div>'; // end batch-content

                    html += '<div class="batch-actions">';

                    if (status == '1') { // Pending
                        html += '<form method="POST" action="' + getSuiteletUrl('release_batch') + '" style="display:inline;width:100%;">';
                        html += '<input type="hidden" name="batch_id" value="' + batchId + '">';
                        html += '<input type="hidden" name="location_id" value="' + locationId + '">';
                        html += '<input type="hidden" name="location_name" value="' + locationName + '">';
                        html += '<button type="submit" class="btn btn-primary btn-block">Release Batch</button>';
                        html += '</form>';
                        html += '<a href="' + getSuiteletUrl('view_batch', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn btn-outline btn-block" style="margin-top:8px;">View Batch</a>';
                    } else if (status == '103') { // Released
                        html += '<a href="' + getSuiteletUrl('picking', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn btn-success btn-block">Start Picking</a>';
                        html += '<a href="' + getSuiteletUrl('view_batch', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn btn-outline btn-block" style="margin-top:8px;">View Batch</a>';
                    } else if (status == '2') { // In Progress
                        html += '<a href="' + getSuiteletUrl('picking', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn btn-success btn-block">Continue Picking</a>';
                        html += '<a href="' + getSuiteletUrl('view_batch', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn btn-outline btn-block" style="margin-top:8px;">View Batch</a>';
                    } else {
                        // Completed or other statuses - only show View Batch
                        html += '<a href="' + getSuiteletUrl('view_batch', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn btn-secondary btn-block">View Batch</a>';
                    }

                    html += '</div>';
                    html += '</div>';
                });

                html += '</div>';

                // Pagination
                if (totalPages > 1) {
                    html += '<div class="pagination" style="display:flex;justify-content:center;align-items:center;gap:8px;margin-top:24px;">';

                    // Previous button
                    if (page > 1) {
                        html += '<a href="' + getSuiteletUrl('batch_list', {status: statusFilter, page: page - 1, location_id: locationId, location_name: locationName}) + '" class="page-btn">← Prev</a>';
                    }

                    // Page numbers
                    var startPage = Math.max(1, page - 2);
                    var endPage = Math.min(totalPages, page + 2);

                    if (startPage > 1) {
                        html += '<a href="' + getSuiteletUrl('batch_list', {status: statusFilter, page: 1, location_id: locationId, location_name: locationName}) + '" class="page-btn">1</a>';
                        if (startPage > 2) html += '<span style="color:#94a3b8;">...</span>';
                    }

                    for (var p = startPage; p <= endPage; p++) {
                        if (p === page) {
                            html += '<span class="page-btn active">' + p + '</span>';
                        } else {
                            html += '<a href="' + getSuiteletUrl('batch_list', {status: statusFilter, page: p, location_id: locationId, location_name: locationName}) + '" class="page-btn">' + p + '</a>';
                        }
                    }

                    if (endPage < totalPages) {
                        if (endPage < totalPages - 1) html += '<span style="color:#94a3b8;">...</span>';
                        html += '<a href="' + getSuiteletUrl('batch_list', {status: statusFilter, page: totalPages, location_id: locationId, location_name: locationName}) + '" class="page-btn">' + totalPages + '</a>';
                    }

                    // Next button
                    if (page < totalPages) {
                        html += '<a href="' + getSuiteletUrl('batch_list', {status: statusFilter, page: page + 1, location_id: locationId, location_name: locationName}) + '" class="page-btn">Next →</a>';
                    }

                    html += '</div>';
                }
            }

            html += '</div>'; // close page-content

            // Universal Camera Scanner Modal
            html += getCameraScannerModal();

            html += getBatchListStyles();

            // JavaScript
            html += '<script>';
            html += 'var locationId = "' + locationId + '";';
            html += 'var locationName = "' + encodeURIComponent(locationName) + '";';

            // Universal scanner script
            html += getUniversalScannerScript();

            // Batch scan handlers
            html += 'document.getElementById("batchScanInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); handleBatchScan(this.value); }';
            html += '});';

            html += 'function openBatchScanner() {';
            html += '  openLiveScanner("batch", function(code) {';
            html += '    document.getElementById("batchScanInput").value = code;';
            html += '    handleBatchScan(code);';
            html += '  });';
            html += '}';

            html += 'function handleBatchScan(value) {';
            html += '  if (!value) return;';
            html += '  var fb = document.getElementById("scanFeedback");';
            html += '  fb.innerHTML = "<span style=\\"color:#3b82f6;\\">Searching batch...</span>";';
            html += '  fetch("' + getSuiteletUrl('validate_batch') + '&batch_number=" + encodeURIComponent(value) + "&location_id=" + locationId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      if (data.success) {';
            html += '        fb.innerHTML = "<span style=\\"color:#22c55e;\\">Found batch: " + data.batchNumber + "</span>";';
            html += '        setTimeout(function() {';
            html += '          window.location.href = "' + getSuiteletUrl('picking') + '&batch_id=" + data.batchId + "&location_id=" + locationId + "&location_name=" + locationName;';
            html += '        }, 500);';
            html += '      } else {';
            html += '        fb.innerHTML = "<span style=\\"color:#ef4444;\\">" + data.message + "</span>";';
            html += '      }';
            html += '    });';
            html += '}';

            // SO scan handlers
            html += 'document.getElementById("soScanInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); handleSOScan(this.value); }';
            html += '});';

            html += 'function openSOScanner() {';
            html += '  openLiveScanner("so", function(code) {';
            html += '    document.getElementById("soScanInput").value = code;';
            html += '    handleSOScan(code);';
            html += '  });';
            html += '}';

            html += 'function handleSOScan(value) {';
            html += '  if (!value) return;';
            html += '  var fb = document.getElementById("scanFeedback");';
            html += '  fb.innerHTML = "<span style=\\"color:#8b5cf6;\\">Searching SO...</span>";';
            html += '  fetch("' + getSuiteletUrl('validate_so') + '&so_number=" + encodeURIComponent(value) + "&location_id=" + locationId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      if (data.success) {';
            html += '        fb.innerHTML = "<span style=\\"color:#22c55e;\\">Found SO: " + data.soNumber + " in batch " + data.batchNumber + "</span>";';
            html += '        setTimeout(function() {';
            html += '          window.location.href = "' + getSuiteletUrl('pick_order') + '&batch_id=" + data.batchId + "&so_id=" + data.soId + "&location_id=" + locationId + "&location_name=" + locationName;';
            html += '        }, 500);';
            html += '      } else {';
            html += '        fb.innerHTML = "<span style=\\"color:#ef4444;\\">" + data.message + "</span>";';
            html += '      }';
            html += '    });';
            html += '}';

            html += 'function goToSO(soId) {';
            html += '  window.location.href = "' + getSuiteletUrl('pick_order') + '&so_id=" + soId + "&location_id=" + locationId + "&location_name=" + locationName;';
            html += '}';

            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        function getBatchListStyles() {
            return '<style>' +
                '.page-content { max-width: 1200px; margin: 0 auto; }' +
                '.page-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }' +
                '.header-left { display: flex; align-items: center; gap: 15px; }' +
                '.back-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; background: #f1f5f9; color: #475569; border-radius: 8px; text-decoration: none; font-size: 14px; font-weight: 500; transition: all 0.2s; }' +
                '.back-btn:hover { background: #e2e8f0; color: #1e293b; }' +
                '.filter-bar { display: flex; gap: 10px; margin-bottom: 20px; flex-wrap: wrap; }' +
                '.filter-chip { padding: 8px 16px; background: #f1f5f9; color: #475569; border-radius: 20px; text-decoration: none; font-size: 14px; }' +
                '.filter-chip.active { background: #3b82f6; color: #fff; }' +
                '.batch-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; }' +
                '.batch-card { background: #fff; border-radius: 12px; padding: 20px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); min-height: 320px; display: flex; flex-direction: column; }' +
                '.batch-card.status-pending { border-left: 4px solid #f59e0b; }' +
                '.batch-card.status-released { border-left: 4px solid #3b82f6; }' +
                '.batch-card.status-inprogress { border-left: 4px solid #8b5cf6; }' +
                '.batch-card.status-completed { border-left: 4px solid #10b981; }' +
                '.batch-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }' +
                '.batch-number { font-size: 18px; font-weight: 700; color: #1e293b; }' +
                '.status-badge { padding: 4px 10px; border-radius: 4px; font-size: 11px; font-weight: 600; text-transform: uppercase; }' +
                '.status-pending { background: #fef3c7; color: #92400e; }' +
                '.status-released { background: #dbeafe; color: #1e40af; }' +
                '.status-inprogress { background: #ede9fe; color: #5b21b6; }' +
                '.status-completed { background: #d1fae5; color: #065f46; }' +
                '.batch-details { margin-bottom: 12px; }' +
                '.detail-row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 13px; }' +
                '.detail-row .label { color: #64748b; }' +
                '.detail-row .value { color: #1e293b; font-weight: 500; }' +
                '.batch-content { flex: 1; }' +
                '.batch-actions { padding-top: 12px; border-top: 1px solid #e2e8f0; margin-top: auto; }' +
                '.btn-block { display: block; width: 100%; text-align: center; }' +
                '.btn-success { background: #10b981; color: #fff; }' +
                '.btn-outline { background: transparent; color: #3b82f6; border: 1px solid #3b82f6; }' +
                '.btn-outline:hover { background: #3b82f6; color: #fff; }' +
                '.btn-secondary { background: #64748b; color: #fff; }' +
                '.pagination { margin-top: 24px; }' +
                '.page-btn { display: inline-flex; align-items: center; justify-content: center; min-width: 36px; height: 36px; padding: 0 12px; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; color: #475569; text-decoration: none; font-size: 14px; }' +
                '.page-btn:hover { background: #f1f5f9; }' +
                '.page-btn.active { background: #3b82f6; color: #fff; border-color: #3b82f6; }' +
                '.empty-state { text-align: center; padding: 60px 20px; }' +
                '.empty-icon { font-size: 64px; margin-bottom: 16px; }' +
                '</style>';
        }

        // ==================== RELEASE BATCH PAGE ====================

        function renderReleaseBatchPage(response, params) {
            // Use centralized location handling
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;

            var html = getHeader('Release Batch', true);

            html += '<div class="page-content">';

            // Location Bar
            html += '<div class="location-bar" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#f8fafc;border-radius:8px;margin-bottom:16px;">';
            html += '<div style="display:flex;align-items:center;gap:8px;">';
            html += '<span>📍</span>';
            html += '<span style="font-weight:600;">' + locationName + '</span>';
            if (locationId) {
                html += '<span style="background:#10b981;color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;">Locked</span>';
            }
            html += '</div>';
            html += '<a href="' + getShippingSuiteletUrl('dashboard') + '" style="color:#3b82f6;text-decoration:none;font-size:14px;">Change</a>';
            html += '</div>';

            html += '<div class="page-header">';
            html += '<a href="' + getSuiteletUrl('landing', {location_id: locationId, location_name: locationName}) + '" class="back-btn">← Back</a>';
            html += '<h1>Release Pending Batches</h1>';
            html += '</div>';

            // Get pending batches with more details
            var filters = [['custrecord_wpb_status', 'is', '1']];
            if (locationId) {
                filters.push('AND');
                filters.push(['custrecord_wpb_location', 'anyof', locationId]);
            }

            var batchSearch = search.create({
                type: 'customrecord_wms_pick_batch',
                filters: filters,
                columns: [
                    search.createColumn({name: 'created', sort: search.Sort.DESC}),
                    'custrecord_wpb_batch_number',
                    'custrecord_wpb_total_lines',
                    'custrecord_wpb_total_qty',
                    'custrecord_wpb_location',
                    'custrecord_wpb_wave_type',
                    'custrecord_wpb_picking_type',
                    'custrecord_wpb_created_by',
                    'custrecord_wpb_created_date'
                ]
            });

            var results = batchSearch.run().getRange({start: 0, end: 100});

            if (results.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">✅</div>';
                html += '<h2>No Pending Batches</h2>';
                html += '<p>All batches have been released.</p>';
                html += '<a href="' + getSuiteletUrl('filters') + '" class="btn btn-primary">Create Batch</a>';
                html += '</div>';
            } else {
                html += '<form method="POST" action="' + getSuiteletUrl('release_batch') + '">';
                html += '<div class="release-actions-top">';
                html += '<div class="release-left">';
                html += '<label class="select-all-label"><input type="checkbox" id="selectAll" onchange="toggleSelectAll(this)"> Select All</label>';
                html += '<span class="batch-count">' + results.length + ' pending batch(es)</span>';
                html += '</div>';
                html += '<button type="submit" class="btn btn-primary">Release Selected</button>';
                html += '</div>';

                html += '<div class="batch-cards">';

                results.forEach(function(result) {
                    var batchId = result.id;
                    var batchNum = result.getValue('custrecord_wpb_batch_number');
                    var lines = result.getValue('custrecord_wpb_total_lines') || 0;
                    var qty = result.getValue('custrecord_wpb_total_qty') || 0;
                    var location = result.getText('custrecord_wpb_location') || '-';
                    var waveType = result.getText('custrecord_wpb_wave_type') || 'Sales Order';
                    var pickingType = result.getText('custrecord_wpb_picking_type') || 'Single Order';
                    var createdBy = result.getText('custrecord_wpb_created_by') || '-';
                    var createdDate = result.getValue('custrecord_wpb_created_date') || '';

                    html += '<div class="batch-card-release">';
                    html += '<div class="batch-card-header">';
                    html += '<label class="batch-select"><input type="checkbox" name="batch_ids" value="' + batchId + '" class="batch-checkbox"></label>';
                    html += '<div class="batch-title">';
                    html += '<span class="batch-num">' + batchNum + '</span>';
                    html += '<span class="batch-status status-pending">Pending</span>';
                    html += '</div>';
                    html += '<button type="submit" name="batch_id" value="' + batchId + '" class="btn btn-sm btn-release">Release</button>';
                    html += '</div>';

                    html += '<div class="batch-card-body">';
                    html += '<div class="batch-stats">';
                    html += '<div class="stat"><span class="stat-value">' + lines + '</span><span class="stat-label">Lines</span></div>';
                    html += '<div class="stat"><span class="stat-value">' + qty + '</span><span class="stat-label">Qty</span></div>';
                    html += '</div>';

                    html += '<div class="batch-details">';
                    html += '<div class="detail-row"><span class="label">Location:</span><span class="value">' + location + '</span></div>';
                    html += '<div class="detail-row"><span class="label">Wave Type:</span><span class="value">' + waveType + '</span></div>';
                    html += '<div class="detail-row"><span class="label">Picking Type:</span><span class="value">' + pickingType + '</span></div>';
                    html += '<div class="detail-row"><span class="label">Created By:</span><span class="value">' + createdBy + '</span></div>';
                    if (createdDate) {
                        html += '<div class="detail-row"><span class="label">Created:</span><span class="value">' + createdDate + '</span></div>';
                    }
                    html += '</div>';
                    html += '</div>';

                    html += '</div>';
                });

                html += '</div>';
                html += '</form>';

                html += '<script>';
                html += 'function toggleSelectAll(cb) {';
                html += '  var checkboxes = document.querySelectorAll(".batch-checkbox");';
                html += '  checkboxes.forEach(function(c) { c.checked = cb.checked; });';
                html += '}';
                html += '</script>';
            }

            html += '</div>'; // close page-content

            html += getReleaseBatchStyles();
            html += getFooter();
            response.write(html);
        }

        function releaseBatch(request, response) {
            var params = request.parameters;
            var batchId = params.batch_id;
            var batchIds = params.batch_ids;
            var redirectTo = params.redirect_to;

            var idsToRelease = [];

            if (batchId) {
                idsToRelease.push(batchId);
            }

            if (batchIds) {
                var ids = Array.isArray(batchIds) ? batchIds : [batchIds];
                ids.forEach(function(id) {
                    if (idsToRelease.indexOf(id) === -1) idsToRelease.push(id);
                });
            }

            log.debug('Release Batch', 'IDs: ' + JSON.stringify(idsToRelease));

            var released = 0;
            idsToRelease.forEach(function(id) {
                try {
                    record.submitFields({
                        type: 'customrecord_wms_pick_batch',
                        id: id,
                        values: {
                            custrecord_wpb_status: '103', // Released
                            custrecord_wpb_released_date: new Date(),
                            custrecord_wpb_released_by: runtime.getCurrentUser().id
                        }
                    });
                    released++;
                } catch(e) {
                    log.error('Release Batch Error', 'ID: ' + id + ', Error: ' + e.message);
                }
            });

            log.audit('Batches Released', 'Count: ' + released);

            if (redirectTo === 'picking' && idsToRelease.length === 1) {
                response.write('<script>window.location.href="' + getSuiteletUrl('picking', {batch_id: idsToRelease[0]}) + '";</script>');
            } else {
                response.write('<script>window.location.href="' + getSuiteletUrl('batch_list', {status: 'released'}) + '";</script>');
            }
        }

        function getReleaseBatchStyles() {
            return '<style>' +
                '.page-content { max-width: 1000px; margin: 0 auto; }' +
                '.page-header { display: flex; align-items: center; gap: 15px; margin-bottom: 20px; }' +
                '.back-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; background: #f1f5f9; color: #475569; border-radius: 8px; text-decoration: none; font-size: 14px; font-weight: 500; transition: all 0.2s; }' +
                '.back-btn:hover { background: #e2e8f0; color: #1e293b; }' +
                '.release-actions-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; padding: 15px 20px; background: #fff; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }' +
                '.release-left { display: flex; align-items: center; gap: 15px; }' +
                '.select-all-label { display: flex; align-items: center; gap: 8px; font-size: 14px; color: #475569; cursor: pointer; }' +
                '.batch-count { font-size: 14px; color: #64748b; }' +
                '.batch-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 15px; }' +
                '.batch-card-release { background: #fff; border-radius: 12px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); overflow: hidden; }' +
                '.batch-card-header { display: flex; align-items: center; gap: 12px; padding: 15px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }' +
                '.batch-select { display: flex; align-items: center; }' +
                '.batch-checkbox { width: 18px; height: 18px; cursor: pointer; }' +
                '.batch-title { flex: 1; }' +
                '.batch-title .batch-num { font-size: 16px; font-weight: 700; color: #1e293b; display: block; }' +
                '.batch-title .batch-status { display: inline-block; margin-top: 4px; }' +
                '.batch-card-body { padding: 15px; }' +
                '.batch-stats { display: flex; gap: 20px; margin-bottom: 15px; padding-bottom: 15px; border-bottom: 1px solid #f1f5f9; }' +
                '.batch-stats .stat { text-align: center; }' +
                '.batch-stats .stat-value { font-size: 24px; font-weight: 700; color: #1e293b; display: block; }' +
                '.batch-stats .stat-label { font-size: 12px; color: #64748b; text-transform: uppercase; }' +
                '.batch-details { display: grid; gap: 8px; }' +
                '.batch-details .detail-row { display: flex; justify-content: space-between; font-size: 13px; }' +
                '.batch-details .label { color: #64748b; }' +
                '.batch-details .value { color: #1e293b; font-weight: 500; }' +
                '.btn-sm { padding: 8px 16px; font-size: 13px; border-radius: 6px; border: none; cursor: pointer; }' +
                '.btn-release { background: #3b82f6; color: #fff; }' +
                '.btn-release:hover { background: #2563eb; }' +
                '@media (max-width: 768px) {' +
                '  .batch-cards { grid-template-columns: 1fr; }' +
                '  .release-actions-top { flex-direction: column; gap: 12px; align-items: stretch; }' +
                '  .release-left { justify-content: space-between; }' +
                '}' +
                '</style>';
        }

        // ==================== ASSIGN PICKER PAGE ====================

        function renderAssignPickerPage(response, params) {
            // Use centralized location handling
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;

            var customerFilter = params.customer_id || '';
            var soFilter = params.so_number || '';
            var statusFilter = params.task_status || '';
            var assigneeFilter = params.assignee_id || '';
            var page = parseInt(params.page) || 1;
            var successMsg = params.success || '';
            var PAGE_SIZE = 100;

            var employees = pickingUtils.getEmployees();
            var customers = pickingUtils.getCustomersForTasks();

            var html = getHeader('Assign Picker', true);

            html += '<div class="page-content">';

            // Location Bar
            html += '<div class="location-bar" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#f8fafc;border-radius:8px;margin-bottom:16px;">';
            html += '<div style="display:flex;align-items:center;gap:8px;">';
            html += '<span>📍</span>';
            html += '<span style="font-weight:600;">' + locationName + '</span>';
            if (locationId) {
                html += '<span style="background:#10b981;color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;">Locked</span>';
            }
            html += '</div>';
            html += '<a href="' + getShippingSuiteletUrl('dashboard') + '" style="color:#3b82f6;text-decoration:none;font-size:14px;">Change</a>';
            html += '</div>';

            // Success Message (inline, no alert)
            if (successMsg) {
                html += '<div class="success-message">';
                html += '<span class="success-icon">✓</span>';
                html += '<span>' + decodeURIComponent(successMsg) + '</span>';
                html += '</div>';
            }

            html += '<div class="page-header">';
            html += '<a href="' + getSuiteletUrl('landing', {location_id: locationId, location_name: locationName}) + '" class="back-btn">← Back</a>';
            html += '<h1>Assign Picker to Tasks</h1>';
            html += '</div>';

            // Filters Section - using GET with proper URL building
            var filterBaseUrl = getSuiteletUrl('assign_picker', {location_id: locationId, location_name: locationName});
            html += '<div class="filter-section">';
            html += '<div class="filter-grid">';

            // Status Filter
            html += '<div class="filter-group">';
            html += '<label>Status</label>';
            html += '<select id="filterStatus" class="form-control" onchange="applyFilters()">';
            html += '<option value="">All Active</option>';
            html += '<option value="1"' + (statusFilter == '1' ? ' selected' : '') + '>Pending</option>';
            html += '<option value="2"' + (statusFilter == '2' ? ' selected' : '') + '>In Progress</option>';
            html += '<option value="4"' + (statusFilter == '4' ? ' selected' : '') + '>Partial</option>';
            html += '</select>';
            html += '</div>';

            // Assignee Filter
            html += '<div class="filter-group">';
            html += '<label>Current Assignee</label>';
            html += '<select id="filterAssignee" class="form-control" onchange="applyFilters()">';
            html += '<option value="">All</option>';
            html += '<option value="unassigned"' + (assigneeFilter === 'unassigned' ? ' selected' : '') + '>Unassigned Only</option>';
            employees.forEach(function(emp) {
                var selected = (assigneeFilter == emp.id) ? ' selected' : '';
                html += '<option value="' + emp.id + '"' + selected + '>' + emp.name + '</option>';
            });
            html += '</select>';
            html += '</div>';

            // Customer Filter
            html += '<div class="filter-group">';
            html += '<label>Customer</label>';
            html += '<select id="filterCustomer" class="form-control" onchange="applyFilters()">';
            html += '<option value="">All Customers</option>';
            customers.forEach(function(cust) {
                var selected = (customerFilter == cust.id) ? ' selected' : '';
                html += '<option value="' + cust.id + '"' + selected + '>' + cust.name + '</option>';
            });
            html += '</select>';
            html += '</div>';

            // SO Number Filter
            html += '<div class="filter-group">';
            html += '<label>SO Number</label>';
            html += '<input type="text" id="filterSO" class="form-control" placeholder="Search SO#" value="' + soFilter + '" onkeyup="debounceFilter()">';
            html += '</div>';

            html += '<button type="button" class="btn btn-secondary" onclick="clearFilters()">Clear</button>';
            html += '</div>';
            html += '</div>';

            // Build task search with deduplication
            var taskFilters = [
                ['custrecord_wpt_status', 'anyof', ['1', '2', '4']]
            ];

            if (statusFilter) {
                taskFilters = [['custrecord_wpt_status', 'is', statusFilter]];
            }

            if (locationId) {
                taskFilters.push('AND');
                taskFilters.push(['custrecord_wpt_batch.custrecord_wpb_location', 'anyof', locationId]);
            }

            if (assigneeFilter === 'unassigned') {
                taskFilters.push('AND');
                taskFilters.push(['custrecord_wpt_assignee', 'isempty', '']);
            } else if (assigneeFilter && assigneeFilter !== 'unassigned') {
                taskFilters.push('AND');
                taskFilters.push(['custrecord_wpt_assignee', 'anyof', assigneeFilter]);
            }

            if (customerFilter) {
                taskFilters.push('AND');
                taskFilters.push(['custrecord_wpt_customer', 'anyof', customerFilter]);
            }

            if (soFilter) {
                taskFilters.push('AND');
                taskFilters.push(['custrecord_wpt_sales_order.tranid', 'contains', soFilter]);
            }

            var taskSearch = search.create({
                type: 'customrecord_wms_pick_task',
                filters: taskFilters,
                columns: [
                    search.createColumn({name: 'internalid', sort: search.Sort.ASC}),
                    'custrecord_wpt_sales_order',
                    search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'}),
                    'custrecord_wpt_item',
                    search.createColumn({name: 'itemid', join: 'custrecord_wpt_item'}),
                    'custrecord_wpt_item_description',
                    'custrecord_wpt_pick_qty',
                    'custrecord_wpt_picked_qty',
                    'custrecord_wpt_status',
                    'custrecord_wpt_assignee',
                    'custrecord_wpt_customer',
                    search.createColumn({name: 'companyname', join: 'custrecord_wpt_customer'}),
                    'custrecord_wpt_est_ship_date',
                    search.createColumn({name: 'custrecord_wpb_batch_number', join: 'custrecord_wpt_batch'})
                ]
            });

            // Deduplication and pagination
            var allTasks = [];
            var seenTaskIds = {};

            taskSearch.run().each(function(result) {
                var taskId = result.id;
                if (seenTaskIds[taskId]) return true;
                seenTaskIds[taskId] = true;

                allTasks.push({
                    id: taskId,
                    batchNum: result.getValue({name: 'custrecord_wpb_batch_number', join: 'custrecord_wpt_batch'}) || '-',
                    soId: result.getValue('custrecord_wpt_sales_order'),
                    soNumber: result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'}) || '-',
                    itemName: result.getValue({name: 'itemid', join: 'custrecord_wpt_item'}) || '-',
                    itemDesc: result.getValue('custrecord_wpt_item_description') || '',
                    pickQty: parseFloat(result.getValue('custrecord_wpt_pick_qty')) || 0,
                    pickedQty: parseFloat(result.getValue('custrecord_wpt_picked_qty')) || 0,
                    status: result.getValue('custrecord_wpt_status'),
                    assigneeName: result.getText('custrecord_wpt_assignee') || '',
                    customerName: result.getValue({name: 'companyname', join: 'custrecord_wpt_customer'}) || '-',
                    estShipDate: result.getValue('custrecord_wpt_est_ship_date') || ''
                });
                return allTasks.length < 1000;
            });

            var totalTasks = allTasks.length;
            var totalPages = Math.ceil(totalTasks / PAGE_SIZE);
            var startIdx = (page - 1) * PAGE_SIZE;
            var endIdx = Math.min(startIdx + PAGE_SIZE, totalTasks);
            var pageTasks = allTasks.slice(startIdx, endIdx);

            // Assignment Form
            html += '<div class="assign-section">';
            html += '<form method="POST" action="' + getSuiteletUrl('do_assign') + '" id="assignForm" onsubmit="return validateAndSubmit()">';
            html += '<input type="hidden" name="task_ids_json" id="taskIdsJson" value="">';

            // Assign Header with multiselect pickers
            html += '<div class="assign-header">';
            html += '<div class="assign-left">';
            html += '<label class="select-all-label"><input type="checkbox" id="selectAllPage" onchange="toggleSelectAllPage(this)"> Select Page</label>';
            html += '<span class="selected-count" id="selectedCount">0 selected</span>';
            html += '</div>';
            html += '<div class="assign-right">';
            html += '<select name="assign_to" id="assignTo" class="form-control" multiple size="3" style="min-width:200px;">';
            employees.forEach(function(emp) {
                html += '<option value="' + emp.id + '">' + emp.name + '</option>';
            });
            html += '</select>';
            html += '<button type="submit" class="btn btn-primary">Assign Selected</button>';
            html += '</div>';
            html += '</div>';

            html += '<p class="assign-hint">Hold Ctrl/Cmd to select multiple pickers</p>';

            if (totalTasks === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">✅</div>';
                html += '<h2>No Tasks Found</h2>';
                html += '<p>No pick tasks match the current filters.</p>';
                html += '</div>';
            } else {
                // Pagination Top
                if (totalPages > 1) {
                    html += renderAssignPagination(page, totalPages, params);
                }

                html += '<div class="task-table-wrapper">';
                html += '<table class="task-table">';
                html += '<thead><tr>';
                html += '<th class="col-check"><input type="checkbox" id="headerCheckbox" onchange="toggleSelectAllPage(this)"></th>';
                html += '<th>Batch</th>';
                html += '<th>SO #</th>';
                html += '<th>Customer</th>';
                html += '<th>Item</th>';
                html += '<th class="col-num">Pick</th>';
                html += '<th class="col-num">Picked</th>';
                html += '<th class="col-num">Remain</th>';
                html += '<th>Status</th>';
                html += '<th>Assignee</th>';
                html += '<th>Ship Date</th>';
                html += '</tr></thead>';
                html += '<tbody>';

                var statusLabels = {'1': 'Pending', '2': 'In Progress', '4': 'Partial'};

                pageTasks.forEach(function(task) {
                    var remaining = task.pickQty - task.pickedQty;
                    var statusLabel = statusLabels[task.status] || task.status;
                    var statusClass = 'status-' + (task.status == '1' ? 'pending' : (task.status == '2' ? 'progress' : 'partial'));

                    var dateClass = '';
                    if (task.estShipDate) {
                        var today = new Date();
                        today.setHours(0, 0, 0, 0);
                        var shipDate = new Date(task.estShipDate);
                        shipDate.setHours(0, 0, 0, 0);
                        var diffDays = Math.ceil((shipDate - today) / (1000 * 60 * 60 * 24));
                        if (diffDays < 0) dateClass = 'date-overdue';
                        else if (diffDays === 0) dateClass = 'date-today';
                        else if (diffDays <= 2) dateClass = 'date-soon';
                    }

                    html += '<tr data-task-id="' + task.id + '">';
                    html += '<td class="col-check"><input type="checkbox" class="task-checkbox" data-id="' + task.id + '" onchange="handleCheckboxChange(this)"></td>';
                    html += '<td>' + task.batchNum + '</td>';
                    html += '<td>' + task.soNumber + '</td>';
                    html += '<td class="col-customer">' + task.customerName + '</td>';
                    html += '<td class="col-item" title="' + task.itemDesc + '">' + task.itemName + '</td>';
                    html += '<td class="col-num">' + task.pickQty + '</td>';
                    html += '<td class="col-num">' + task.pickedQty + '</td>';
                    html += '<td class="col-num"><strong>' + remaining + '</strong></td>';
                    html += '<td><span class="status-badge ' + statusClass + '">' + statusLabel + '</span></td>';
                    html += '<td>' + (task.assigneeName || '<span class="unassigned">-</span>') + '</td>';
                    html += '<td class="' + dateClass + '">' + (task.estShipDate || '-') + '</td>';
                    html += '</tr>';
                });

                html += '</tbody>';
                html += '</table>';
                html += '</div>';

                // Pagination Bottom
                html += '<div class="table-footer">';
                html += '<span>Showing ' + (startIdx + 1) + '-' + endIdx + ' of ' + totalTasks + ' tasks</span>';
                if (totalPages > 1) {
                    html += renderAssignPagination(page, totalPages, params);
                }
                html += '</div>';
            }

            html += '</form>';
            html += '</div>';

            // JavaScript for selection persistence and filters
            html += '<script>';
            html += 'var selectedTasks = JSON.parse(sessionStorage.getItem("assignSelectedTasks") || "[]");';
            html += 'var filterTimeout = null;';

            // Initialize checkboxes from sessionStorage
            html += 'document.addEventListener("DOMContentLoaded", function() {';
            html += '  restoreSelections();';
            html += '  updateSelectedCount();';
            html += '});';

            html += 'function restoreSelections() {';
            html += '  var checkboxes = document.querySelectorAll(".task-checkbox");';
            html += '  checkboxes.forEach(function(cb) {';
            html += '    if (selectedTasks.indexOf(cb.dataset.id) !== -1) cb.checked = true;';
            html += '  });';
            html += '}';

            html += 'function handleCheckboxChange(cb) {';
            html += '  var taskId = cb.dataset.id;';
            html += '  if (cb.checked) {';
            html += '    if (selectedTasks.indexOf(taskId) === -1) selectedTasks.push(taskId);';
            html += '  } else {';
            html += '    selectedTasks = selectedTasks.filter(function(id) { return id !== taskId; });';
            html += '  }';
            html += '  sessionStorage.setItem("assignSelectedTasks", JSON.stringify(selectedTasks));';
            html += '  updateSelectedCount();';
            html += '}';

            html += 'function toggleSelectAllPage(cb) {';
            html += '  var checkboxes = document.querySelectorAll(".task-checkbox");';
            html += '  checkboxes.forEach(function(c) {';
            html += '    c.checked = cb.checked;';
            html += '    handleCheckboxChange(c);';
            html += '  });';
            html += '}';

            html += 'function updateSelectedCount() {';
            html += '  document.getElementById("selectedCount").textContent = selectedTasks.length + " selected";';
            html += '}';

            html += 'function validateAndSubmit() {';
            html += '  if (selectedTasks.length === 0) {';
            html += '    showMessage("Please select at least one task", "error");';
            html += '    return false;';
            html += '  }';
            html += '  var assignTo = document.getElementById("assignTo");';
            html += '  var selectedPickers = Array.from(assignTo.selectedOptions).map(function(o) { return o.value; });';
            html += '  if (selectedPickers.length === 0) {';
            html += '    showMessage("Please select at least one picker", "error");';
            html += '    return false;';
            html += '  }';
            html += '  document.getElementById("taskIdsJson").value = JSON.stringify({taskIds: selectedTasks, assignees: selectedPickers});';
            html += '  sessionStorage.removeItem("assignSelectedTasks");';
            html += '  return true;';
            html += '}';

            html += 'function showMessage(msg, type) {';
            html += '  var existing = document.querySelector(".inline-message");';
            html += '  if (existing) existing.remove();';
            html += '  var div = document.createElement("div");';
            html += '  div.className = "inline-message " + type;';
            html += '  div.innerHTML = msg;';
            html += '  document.querySelector(".assign-header").insertAdjacentElement("afterend", div);';
            html += '  setTimeout(function() { div.remove(); }, 5000);';
            html += '}';

            // Filter functions
            html += 'function applyFilters() {';
            html += '  var status = document.getElementById("filterStatus").value;';
            html += '  var assignee = document.getElementById("filterAssignee").value;';
            html += '  var customer = document.getElementById("filterCustomer").value;';
            html += '  var so = document.getElementById("filterSO").value;';
            html += '  var url = "' + filterBaseUrl + '&task_status=" + status + "&assignee_id=" + assignee + "&customer_id=" + customer + "&so_number=" + encodeURIComponent(so);';
            html += '  window.location.href = url;';
            html += '}';

            html += 'function debounceFilter() {';
            html += '  clearTimeout(filterTimeout);';
            html += '  filterTimeout = setTimeout(applyFilters, 800);';
            html += '}';

            html += 'function clearFilters() {';
            html += '  window.location.href = "' + filterBaseUrl + '";';
            html += '}';

            html += '</script>';

            html += '</div>'; // close page-content

            html += getAssignPickerStyles();
            html += getFooter();
            response.write(html);
        }

        function renderAssignPagination(currentPage, totalPages, params) {
            var html = '<div class="pagination">';
            var baseParams = {
                task_status: params.task_status || '',
                assignee_id: params.assignee_id || '',
                customer_id: params.customer_id || '',
                so_number: params.so_number || ''
            };

            if (currentPage > 1) {
                baseParams.page = currentPage - 1;
                html += '<a href="' + getSuiteletUrl('assign_picker', baseParams) + '" class="page-btn">← Prev</a>';
            }

            html += '<span class="page-info">Page ' + currentPage + ' of ' + totalPages + '</span>';

            if (currentPage < totalPages) {
                baseParams.page = currentPage + 1;
                html += '<a href="' + getSuiteletUrl('assign_picker', baseParams) + '" class="page-btn">Next →</a>';
            }

            html += '</div>';
            return html;
        }

        /**
         * Handle picker assignment
         */
        function doAssignPicker(request, response) {
            var params = request.parameters;
            var taskIdsJson = params.task_ids_json;

            if (!taskIdsJson) {
                response.write('<script>window.location.href="' + getSuiteletUrl('assign_picker', {success: encodeURIComponent('Please select tasks and pickers')}) + '";</script>');
                return;
            }

            var data;
            try {
                data = JSON.parse(taskIdsJson);
            } catch(e) {
                log.error('Parse Error', e);
                response.write('<script>window.location.href="' + getSuiteletUrl('assign_picker', {success: encodeURIComponent('Invalid data')}) + '";</script>');
                return;
            }

            var taskIds = data.taskIds || [];
            var assignees = data.assignees || [];

            if (taskIds.length === 0 || assignees.length === 0) {
                response.write('<script>window.location.href="' + getSuiteletUrl('assign_picker', {success: encodeURIComponent('Please select tasks and pickers')}) + '";</script>');
                return;
            }

            log.debug('Assign Picker', 'Tasks: ' + taskIds.length + ', Assignees: ' + assignees.length);

            // Build task-wise assignment data (existing assignees + new ones)
            var taskAssignments = buildTaskAssignments(taskIds, assignees);

            // If more than 50 tasks, use Map/Reduce
            if (taskIds.length > 1) {
                try {
                    var mrTask = task.create({
                        taskType: task.TaskType.MAP_REDUCE,
                        scriptId: 'customscript_wms_assign_mr',
                        deploymentId: 'customdeploy_wms_assign_mr',
                        params: {
                            custscript_wms_assign_data: JSON.stringify(taskAssignments)
                        }
                    });
                    var mrTaskId = mrTask.submit();

                    log.audit('M/R Task Submitted', 'Task ID: ' + mrTaskId + ', Tasks: ' + taskIds.length);

                    // Redirect to processing page to show status
                    response.write('<script>window.location.href="' + getSuiteletUrl('mr_processing', {
                        task_id: mrTaskId,
                        task_count: taskIds.length,
                        type: 'assign'
                    }) + '";</script>');
                } catch(e) {
                    log.error('M/R Submit Error', e);
                    doDirectAssignment(taskAssignments, assignees.length, response);
                }
            } else {
                doDirectAssignment(taskAssignments, assignees.length, response);
            }
        }

        /**
         * Build task-wise assignment data with existing + new assignees
         * @param {Array} taskIds - Array of task IDs
         * @param {Array} newAssignees - Array of new assignee IDs to add
         */
        function buildTaskAssignments(taskIds, newAssignees) {
            var assignments = [];

            // Ensure newAssignees is array of strings
            var newAssigneeStrs = newAssignees.map(function(id) { return id.toString(); });

            // Get existing assignees for all tasks
            var taskSearch = search.create({
                type: 'customrecord_wms_pick_task',
                filters: [['internalid', 'anyof', taskIds]],
                columns: ['internalid', 'custrecord_wpt_assignee']
            });

            var taskAssigneeMap = {};
            taskSearch.run().each(function(result) {
                var taskId = result.getValue('internalid');
                var assignees = [];

                // Get existing assignees
                // var assigneeField = result.getValue('custrecord_wpt_assignee');
                // if (assigneeField) {
                //     var existingIds = assigneeField.toString().split(',');
                //     existingIds.forEach(function(id) {
                //         if (id && assignees.indexOf(id) === -1) {
                //             assignees.push(id);
                //         }
                //     });
                // }

                // Add each new assignee if not exists
                newAssigneeStrs.forEach(function(newId) {
                    if (assignees.indexOf(newId) === -1) {
                        assignees.push(newId);
                    }
                });

                taskAssigneeMap[taskId] = assignees;
                return true;
            });

            // Build assignments array
            taskIds.forEach(function(taskId) {
                assignments.push({
                    taskId: taskId,
                    assignees: taskAssigneeMap[taskId] || newAssigneeStrs
                });
            });

            return assignments;
        }

        /**
         * Direct assignment for small batches
         */
        function doDirectAssignment(taskAssignments, assigneeCount, response) {
            var updated = 0;
            taskAssignments.forEach(function(assignment) {
                try {
                    record.submitFields({
                        type: 'customrecord_wms_pick_task',
                        id: assignment.taskId,
                        values: {
                            custrecord_wpt_assignee: assignment.assignees
                        }
                    });
                    updated++;
                } catch(e) {
                    log.error('Assignment Error', 'Task: ' + assignment.taskId + ', Error: ' + e.message);
                }
            });

            log.audit('Tasks Assigned', 'Count: ' + updated + ', Assignees: ' + assigneeCount);

            var msg = encodeURIComponent(updated + ' task(s) assigned to ' + assigneeCount + ' picker(s) successfully');
            response.write('<script>window.location.href="' + getSuiteletUrl('assign_picker', {success: msg}) + '";</script>');
        }

        function getAssignPickerStyles() {
            return '<style>' +
                '.page-content { max-width: 1200px; margin: 0 auto; }' +
                '.page-header { display: flex; align-items: center; gap: 15px; margin-bottom: 20px; }' +
                '.back-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; background: #f1f5f9; color: #475569; border-radius: 8px; text-decoration: none; font-size: 14px; font-weight: 500; transition: all 0.2s; }' +
                '.back-btn:hover { background: #e2e8f0; color: #1e293b; }' +
                '.success-message { background: #d1fae5; color: #065f46; padding: 12px 20px; border-radius: 8px; margin-bottom: 15px; display: flex; align-items: center; gap: 10px; }' +
                '.success-icon { font-size: 18px; }' +
                '.inline-message { padding: 10px 15px; border-radius: 6px; margin: 10px 0; font-size: 14px; }' +
                '.inline-message.error { background: #fee2e2; color: #991b1b; }' +
                '.inline-message.success { background: #d1fae5; color: #065f46; }' +
                '.filter-section { background: #fff; border-radius: 12px; padding: 15px 20px; margin-bottom: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }' +
                '.filter-grid { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }' +
                '.filter-group { flex: 1; min-width: 150px; max-width: 200px; }' +
                '.filter-group label { display: block; font-size: 11px; color: #64748b; margin-bottom: 4px; text-transform: uppercase; }' +
                '.filter-group input, .filter-group select { width: 100%; }' +
                '.assign-section { background: #fff; border-radius: 12px; padding: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }' +
                '.assign-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid #e2e8f0; }' +
                '.assign-left { display: flex; align-items: center; gap: 12px; }' +
                '.assign-right { display: flex; align-items: flex-start; gap: 10px; }' +
                '.assign-hint { font-size: 12px; color: #64748b; margin: 0 0 10px 0; }' +
                '.selected-count { font-size: 14px; color: #64748b; font-weight: 600; }' +
                '.task-table-wrapper { overflow-x: auto; max-height: 60vh; }' +
                '.task-table { width: 100%; border-collapse: collapse; font-size: 13px; }' +
                '.task-table th, .task-table td { padding: 8px 6px; text-align: left; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }' +
                '.task-table th { background: #f8fafc; font-weight: 600; color: #475569; text-transform: uppercase; font-size: 10px; position: sticky; top: 0; z-index: 1; }' +
                '.task-table tbody tr:hover { background: #f1f5f9; }' +
                '.col-check { width: 35px; text-align: center; }' +
                '.col-num { text-align: right; width: 60px; }' +
                '.col-customer, .col-item { max-width: 150px; overflow: hidden; text-overflow: ellipsis; }' +
                '.unassigned { color: #94a3b8; }' +
                '.date-overdue { color: #dc2626; font-weight: 600; }' +
                '.date-today { color: #f59e0b; font-weight: 600; }' +
                '.date-soon { color: #3b82f6; }' +
                '.status-partial { background: #fef3c7; color: #92400e; }' +
                '.table-footer { padding: 12px 0; font-size: 13px; color: #64748b; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; }' +
                '.pagination { display: flex; align-items: center; gap: 10px; }' +
                '.page-btn { padding: 6px 12px; background: #f1f5f9; color: #475569; border-radius: 6px; text-decoration: none; font-size: 13px; }' +
                '.page-btn:hover { background: #e2e8f0; }' +
                '.page-info { font-size: 13px; color: #64748b; }' +
                '@media (max-width: 768px) {' +
                '  .filter-grid { flex-direction: column; }' +
                '  .filter-group { max-width: 100%; }' +
                '  .assign-header { flex-direction: column; align-items: stretch; }' +
                '  .assign-left, .assign-right { justify-content: space-between; }' +
                '  .assign-right { flex-direction: column; }' +
                '  .assign-right select { width: 100%; }' +
                '  .task-table { font-size: 12px; }' +
                '  .task-table th, .task-table td { padding: 6px 4px; }' +
                '  .col-customer, .col-item { max-width: 100px; }' +
                '}' +
                '</style>';
        }

        // ==================== M/R PROCESSING PAGE ====================

        /**
         * Render M/R Processing page with loading screen
         */
        function renderMRProcessingPage(response, params) {
            var mrTaskId = params.task_id || '';
            var taskCount = params.task_count || '0';
            var processType = params.type || 'assign';

            if (!mrTaskId) {
                response.write('<script>window.location.href="' + getSuiteletUrl('landing') + '";</script>');
                return;
            }

            var html = getHeader('Processing', false);

            html += '<div class="processing-container">';
            html += '<div class="processing-card">';

            // Processing icon/animation
            html += '<div class="processing-icon">';
            html += '<div class="spinner"></div>';
            html += '</div>';

            html += '<h1 class="processing-title">Processing Assignment</h1>';
            html += '<p class="processing-subtitle">Assigning pickers to <strong>' + taskCount + '</strong> tasks...</p>';

            // Status display
            html += '<div class="status-display">';
            html += '<div class="status-item">';
            html += '<span class="status-label">Status:</span>';
            html += '<span class="status-value" id="statusText">Initializing...</span>';
            html += '</div>';
            html += '<div class="status-item">';
            html += '<span class="status-label">Stage:</span>';
            html += '<span class="status-value" id="stageText">-</span>';
            html += '</div>';
            html += '</div>';

            // Progress bar
            html += '<div class="progress-container">';
            html += '<div class="progress-bar" id="progressBar"></div>';
            html += '</div>';
            html += '<p class="progress-text" id="progressText">Please wait...</p>';

            html += '<div class="processing-note">';
            html += '<p>Do not close this page. You will be redirected automatically when complete.</p>';
            html += '</div>';

            html += '</div>'; // close processing-card
            html += '</div>'; // close processing-container

            // Polling script
            html += '<script>';
            html += 'var taskId = "' + mrTaskId + '";';
            html += 'var checkInterval = null;';
            html += 'var checkCount = 0;';
            html += 'var maxChecks = 120;'; // 2 minutes max (every 1 second)

            html += 'function checkStatus() {';
            html += '  checkCount++;';
            html += '  if (checkCount > maxChecks) {';
            html += '    clearInterval(checkInterval);';
            html += '    document.getElementById("statusText").textContent = "Timeout - Please check batch list";';
            html += '    document.getElementById("progressText").textContent = "Taking longer than expected. You may close this page.";';
            html += '    setTimeout(function() { window.location.href = "' + getSuiteletUrl('assign_picker', {success: encodeURIComponent('Assignment processing. Check back shortly.')}) + '"; }, 3000);';
            html += '    return;';
            html += '  }';

            html += '  var xhr = new XMLHttpRequest();';
            html += '  xhr.open("GET", "' + getSuiteletUrl('check_mr_status') + '&task_id=" + taskId, true);';
            html += '  xhr.onreadystatechange = function() {';
            html += '    if (xhr.readyState === 4) {';
            html += '      if (xhr.status === 200) {';
            html += '        try {';
            html += '          var result = JSON.parse(xhr.responseText);';
            html += '          updateUI(result);';
            html += '        } catch(e) {';
            html += '          console.error("Parse error", e);';
            html += '        }';
            html += '      }';
            html += '    }';
            html += '  };';
            html += '  xhr.send();';
            html += '}';

            html += 'function updateUI(result) {';
            html += '  document.getElementById("statusText").textContent = result.status || "-";';
            html += '  document.getElementById("stageText").textContent = result.stage || "-";';

            html += '  var progress = 0;';
            html += '  if (result.status === "PENDING") progress = 10;';
            html += '  else if (result.status === "PROCESSING") {';
            html += '    if (result.stage === "GET_INPUT_DATA") progress = 20;';
            html += '    else if (result.stage === "MAP") progress = 50;';
            html += '    else if (result.stage === "REDUCE") progress = 75;';
            html += '    else if (result.stage === "SUMMARIZE") progress = 90;';
            html += '    else progress = 40;';
            html += '  }';
            html += '  else if (result.status === "COMPLETE") progress = 100;';

            html += '  document.getElementById("progressBar").style.width = progress + "%";';

            html += '  if (result.status === "COMPLETE") {';
            html += '    clearInterval(checkInterval);';
            html += '    document.getElementById("progressText").textContent = "Assignment complete! Redirecting...";';
            html += '    setTimeout(function() { window.location.href = "' + getSuiteletUrl('assign_picker', {success: encodeURIComponent('Assignment completed successfully! Email notifications sent.')}) + '"; }, 1500);';
            html += '  } else if (result.status === "FAILED") {';
            html += '    clearInterval(checkInterval);';
            html += '    document.getElementById("progressText").textContent = "Assignment failed. Please try again.";';
            html += '    document.getElementById("progressBar").classList.add("error");';
            html += '    setTimeout(function() { window.location.href = "' + getSuiteletUrl('assign_picker', {success: encodeURIComponent('Assignment failed. Please try again.')}) + '"; }, 3000);';
            html += '  } else {';
            html += '    document.getElementById("progressText").textContent = "Processing... (" + checkCount + "s)";';
            html += '  }';
            html += '}';

            html += 'checkStatus();';
            html += 'checkInterval = setInterval(checkStatus, 1000);';
            html += '</script>';

            // Styles
            html += '<style>';
            html += '.processing-container { display: flex; justify-content: center; align-items: center; min-height: 60vh; padding: 20px; }';
            html += '.processing-card { background: #fff; border-radius: 16px; padding: 40px; text-align: center; box-shadow: 0 4px 20px rgba(0,0,0,0.1); max-width: 450px; width: 100%; }';

            html += '.processing-icon { margin-bottom: 25px; }';
            html += '.spinner { width: 60px; height: 60px; border: 4px solid #e2e8f0; border-top: 4px solid #3b82f6; border-radius: 50%; margin: 0 auto; animation: spin 1s linear infinite; }';
            html += '@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }';

            html += '.processing-title { font-size: 24px; font-weight: 700; color: #1e293b; margin: 0 0 10px 0; }';
            html += '.processing-subtitle { font-size: 16px; color: #64748b; margin: 0 0 25px 0; }';

            html += '.status-display { background: #f8fafc; border-radius: 10px; padding: 15px; margin-bottom: 25px; }';
            html += '.status-item { display: flex; justify-content: space-between; padding: 8px 0; font-size: 14px; }';
            html += '.status-item:not(:last-child) { border-bottom: 1px solid #e2e8f0; }';
            html += '.status-label { color: #64748b; }';
            html += '.status-value { color: #1e293b; font-weight: 600; }';

            html += '.progress-container { background: #e2e8f0; border-radius: 10px; height: 12px; overflow: hidden; margin-bottom: 15px; }';
            html += '.progress-bar { height: 100%; background: linear-gradient(90deg, #3b82f6, #60a5fa); border-radius: 10px; width: 0%; transition: width 0.5s ease; }';
            html += '.progress-bar.error { background: linear-gradient(90deg, #ef4444, #f87171); }';
            html += '.progress-text { font-size: 14px; color: #64748b; margin: 0; }';

            html += '.processing-note { margin-top: 25px; padding: 15px; background: #fef3c7; border-radius: 8px; }';
            html += '.processing-note p { margin: 0; font-size: 13px; color: #92400e; }';
            html += '</style>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Check M/R Task Status - returns JSON
         */
        function checkMRTaskStatus(response, params) {
            var mrTaskId = params.task_id || '';

            var result = {
                status: 'UNKNOWN',
                stage: '-',
                percentComplete: 0
            };

            if (!mrTaskId) {
                response.setHeader({name: 'Content-Type', value: 'application/json'});
                response.write(JSON.stringify(result));
                return;
            }

            try {
                var taskStatus = task.checkStatus({
                    taskId: mrTaskId
                });

                result.status = taskStatus.status;
                result.stage = taskStatus.stage || '-';
                result.percentComplete = taskStatus.getPercentageCompleted ? taskStatus.getPercentageCompleted() : 0;

                log.debug('M/R Task Status', 'ID: ' + mrTaskId + ', Status: ' + result.status + ', Stage: ' + result.stage);

            } catch(e) {
                log.error('Check M/R Status Error', e);
                result.status = 'ERROR';
                result.error = e.message;
            }

            response.setHeader({name: 'Content-Type', value: 'application/json'});
            response.write(JSON.stringify(result));
        }

        // ==================== FILTER PAGE ====================

        function renderFilterPage(response, params) {
            // Use centralized location handling
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;

            // SAFEGUARD: If no location is set and user didn't come from landing page,
            // redirect to landing page to prevent accidental access to Search Builder
            if (!locationId && !params.location_id) {
                log.debug('renderFilterPage', 'No location set, redirecting to landing page');
                response.write('<script>window.location.href="' + getSuiteletUrl('landing') + '";</script>');
                return;
            }

            var html = getHeader('Picking', true);

            // Location Header
            html += '<div class="location-bar" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#f8fafc;border-radius:8px;margin-bottom:16px;">';
            html += '<div style="display:flex;align-items:center;gap:8px;">';
            html += '<span>📍</span>';
            html += '<span style="font-weight:600;">' + locationName + '</span>';
            if (locationId) {
                html += '<span style="background:#10b981;color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;">Locked</span>';
            }
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('landing', {location_id: locationId, location_name: locationName}) + '" style="color:#3b82f6;text-decoration:none;font-size:14px;">← Back</a>';
            html += '</div>';

            // Page Title
            html += '<div class="page-header">';
            html += '<h1>Search Builder</h1>';
            html += '<p>Configure filters to find orders for picking</p>';
            html += '</div>';

            html += '<form id="searchForm" method="POST" action="' + getSuiteletUrl('search') + '">';

            // Location Section
            html += '<div class="form-card">';
            html += '<div class="card-header">';
            html += '<span class="card-icon">🏭</span>';
            html += '<span class="card-title">Location</span>';
            html += '</div>';
            html += '<div class="card-body">';
            html += '<div class="form-group">';
            html += '<label class="form-label">Warehouse Location <span class="required">*</span></label>';
            html += '<select name="location_id" id="location_id" class="form-control" required>';
            html += '<option value="">Select Location</option>';
            var locations = pickingUtils.getLocations();
            locations.forEach(function(loc) {
                var selected = (loc.id == locationId) ? ' selected' : '';
                html += '<option value="' + loc.id + '"' + selected + '>' + loc.name + '</option>';
            });
            html += '</select>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // Order Filters Section
            html += '<div class="form-card">';
            html += '<div class="card-header">';
            html += '<span class="card-icon">📋</span>';
            html += '<span class="card-title">Order Filters</span>';
            html += '</div>';
            html += '<div class="card-body">';

            // Customers
            html += '<div class="form-group">';
            html += '<label class="form-label">Customers</label>';
            html += '<select name="customers" id="customers" class="form-control" multiple>';
            html += '</select>';
            html += '<span class="form-hint">Leave empty for all customers</span>';
            html += '</div>';

            // SO Status
            html += '<div class="form-group">';
            html += '<label class="form-label">Order Status</label>';
            html += '<div class="checkbox-row">';
            html += '<label class="checkbox-item"><input type="checkbox" name="status_pending" value="1" checked><span class="checkmark"></span><span class="check-label">Pending Fulfillment</span></label>';
            html += '<label class="checkbox-item"><input type="checkbox" name="status_partial" value="1" checked><span class="checkmark"></span><span class="check-label">Partially Fulfilled</span></label>';
            html += '</div>';
            html += '</div>';

            // Ship Date Range
            html += '<div class="form-row">';
            html += '<div class="form-group half">';
            html += '<label class="form-label">Ship Date From</label>';
            html += '<input type="date" name="ship_date_from" id="ship_date_from" class="form-control">';
            html += '</div>';
            html += '<div class="form-group half">';
            html += '<label class="form-label">Ship Date To</label>';
            html += '<input type="date" name="ship_date_to" id="ship_date_to" class="form-control">';
            html += '</div>';
            html += '</div>';

            // Est Ship Date Range
            html += '<div class="form-row">';
            html += '<div class="form-group half">';
            html += '<label class="form-label">Est. Ship Date From</label>';
            html += '<input type="date" name="est_ship_from" id="est_ship_from" class="form-control">';
            html += '</div>';
            html += '<div class="form-group half">';
            html += '<label class="form-label">Est. Ship Date To</label>';
            html += '<input type="date" name="est_ship_to" id="est_ship_to" class="form-control">';
            html += '</div>';
            html += '</div>';
            html += '<span class="form-hint">Line level field: custcol_emea_estshipdate</span>';

            html += '</div>';
            html += '</div>';

            // Item Filters Section
            html += '<div class="form-card">';
            html += '<div class="card-header">';
            html += '<span class="card-icon">📦</span>';
            html += '<span class="card-title">Item Filters</span>';
            html += '</div>';
            html += '<div class="card-body">';

            // Is Serialized
            html += '<div class="form-group">';
            html += '<label class="checkbox-item standalone">';
            html += '<input type="checkbox" name="is_serialized" id="is_serialized" value="1">';
            html += '<span class="checkmark"></span>';
            html += '<span class="check-label">Only Serialized Items</span>';
            html += '</label>';
            html += '</div>';

            // Items Multi-select
            html += '<div class="form-group">';
            html += '<label class="form-label">Specific Items</label>';
            html += '<select name="items" id="items" class="form-control" multiple>';
            html += '</select>';
            html += '<span class="form-hint">Leave empty for all items</span>';
            html += '</div>';

            html += '</div>';
            html += '</div>';

            // Additional Filters Section (Collapsible)
            html += '<div class="form-card collapsible">';
            html += '<div class="card-header" onclick="toggleCard(this)">';
            html += '<span class="card-icon">⚙️</span>';
            html += '<span class="card-title">Additional Filters</span>';
            html += '<span class="toggle-icon">+</span>';
            html += '</div>';
            html += '<div class="card-body" style="display:none;">';

            // Priority
            html += '<div class="form-group">';
            html += '<label class="form-label">Priority</label>';
            html += '<div class="checkbox-row">';
            html += '<label class="checkbox-item"><input type="checkbox" name="priority_high" value="1"><span class="checkmark"></span><span class="check-label">High</span></label>';
            html += '<label class="checkbox-item"><input type="checkbox" name="priority_normal" value="1"><span class="checkmark"></span><span class="check-label">Normal</span></label>';
            html += '<label class="checkbox-item"><input type="checkbox" name="priority_low" value="1"><span class="checkmark"></span><span class="check-label">Low</span></label>';
            html += '</div>';
            html += '</div>';

            // Order Date Range
            html += '<div class="form-row">';
            html += '<div class="form-group half">';
            html += '<label class="form-label">Order Date From</label>';
            html += '<input type="date" name="order_date_from" id="order_date_from" class="form-control">';
            html += '</div>';
            html += '<div class="form-group half">';
            html += '<label class="form-label">Order Date To</label>';
            html += '<input type="date" name="order_date_to" id="order_date_to" class="form-control">';
            html += '</div>';
            html += '</div>';

            // Ship Method
            html += '<div class="form-group">';
            html += '<label class="form-label">Ship Method</label>';
            html += '<select name="ship_method" id="ship_method" class="form-control">';
            html += '<option value="">All Ship Methods</option>';
            var shipMethods = pickingUtils.getShipMethods();
            shipMethods.forEach(function(sm) {
                html += '<option value="' + sm.id + '">' + sm.name + '</option>';
            });
            html += '</select>';
            html += '</div>';

            html += '</div>';
            html += '</div>';

            html += '</form>';

            // Fixed Action Bar
            html += '<div class="action-bar">';
            html += '<button type="button" class="btn btn-secondary" onclick="clearFilters()">Clear</button>';
            html += '<button type="button" class="btn btn-primary" onclick="submitSearch()">Search Orders</button>';
            html += '</div>';

            // JavaScript
            html += '<script>';
            html += 'function toggleCard(el) {';
            html += '  var body = el.nextElementSibling;';
            html += '  var icon = el.querySelector(".toggle-icon");';
            html += '  if (body.style.display === "none") {';
            html += '    body.style.display = "block";';
            html += '    icon.textContent = "−";';
            html += '  } else {';
            html += '    body.style.display = "none";';
            html += '    icon.textContent = "+";';
            html += '  }';
            html += '}';
            html += 'function clearFilters() {';
            html += '  document.getElementById("searchForm").reset();';
            html += '  document.querySelectorAll("select[multiple] option").forEach(function(opt) { opt.selected = false; });';
            html += '}';
            html += 'function submitSearch() {';
            html += '  var loc = document.getElementById("location_id").value;';
            html += '  if (!loc) { alert("Please select a location"); return; }';
            html += '  document.getElementById("searchForm").submit();';
            html += '}';
            html += 'document.addEventListener("DOMContentLoaded", function() {';
            html += '  loadCustomers();';
            html += '  loadItems();';
            html += '});';
            html += 'function loadCustomers() {';
            html += '  fetch("' + getSuiteletUrl('get_customers') + '")';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      var sel = document.getElementById("customers");';
            html += '      data.forEach(function(c) {';
            html += '        var opt = document.createElement("option");';
            html += '        opt.value = c.id;';
            html += '        opt.textContent = c.name;';
            html += '        sel.appendChild(opt);';
            html += '      });';
            html += '    });';
            html += '}';
            html += 'function loadItems() {';
            html += '  fetch("' + getSuiteletUrl('get_items') + '")';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      var sel = document.getElementById("items");';
            html += '      data.forEach(function(i) {';
            html += '        var opt = document.createElement("option");';
            html += '        opt.value = i.id;';
            html += '        opt.textContent = i.name;';
            html += '        sel.appendChild(opt);';
            html += '      });';
            html += '    });';
            html += '}';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        // ==================== SEARCH PROCESSING ====================

        function processSearch(request, response) {
            var params = request.parameters;

            var searchFilters = {
                location_id: params.location_id,
                customers: params.customers ? (Array.isArray(params.customers) ? params.customers : [params.customers]) : [],
                status_pending: params.status_pending === '1',
                status_partial: params.status_partial === '1',
                ship_date_from: params.ship_date_from,
                ship_date_to: params.ship_date_to,
                est_ship_from: params.est_ship_from,
                est_ship_to: params.est_ship_to,
                is_serialized: params.is_serialized === '1',
                items: params.items ? (Array.isArray(params.items) ? params.items : [params.items]) : [],
                priority_high: params.priority_high === '1',
                priority_normal: params.priority_normal === '1',
                priority_low: params.priority_low === '1',
                order_date_from: params.order_date_from,
                order_date_to: params.order_date_to,
                ship_method: params.ship_method
            };

            setSession('picking_filters', searchFilters);
            // Clear browser sessionStorage for selections on new search
            response.write('<script>sessionStorage.removeItem("wms_picking_selections");window.location.href="' + getSuiteletUrl('results', {page: 1}) + '";</script>');
        }

        // ==================== RESULTS PAGE ====================

        function renderResults(response, params) {
            var page = parseInt(params.page) || 1;
            var filters = getSession('picking_filters');

            if (!filters) {
                // Redirect to landing page instead of filters to avoid accidental Search Builder access
                log.debug('renderResults', 'No filters in session, redirecting to landing page');
                response.write('<script>window.location.href="' + getSuiteletUrl('landing') + '";</script>');
                return;
            }

            var html = getHeader('Search Results', true);

            // Location Header
            html += '<div class="location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📋</span>';
            html += '<span class="location-name">Search Results</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('filters') + '" class="back-link">Modify Filters</a>';
            html += '</div>';

            // Get results
            var searchResults = executeSearch(filters, page);

            // Summary Stats
            html += '<div class="stats-bar">';
            html += '<div class="stat-item">';
            html += '<span class="stat-value">' + searchResults.totalOrders + '</span>';
            html += '<span class="stat-label">Orders</span>';
            html += '</div>';
            html += '<div class="stat-item">';
            html += '<span class="stat-value">' + searchResults.totalLines + '</span>';
            html += '<span class="stat-label">Lines</span>';
            html += '</div>';
            html += '<div class="stat-item">';
            html += '<span class="stat-value">' + searchResults.totalQty + '</span>';
            html += '<span class="stat-label">Total Qty</span>';
            html += '</div>';
            html += '</div>';

            // Select All Bar with Page Jump
            html += '<div class="select-bar">';
            html += '<label class="checkbox-item">';
            html += '<input type="checkbox" id="selectAll" onchange="toggleSelectAll(this)">';
            html += '<span class="checkmark"></span>';
            html += '<span class="check-label">Select All</span>';
            html += '</label>';
            html += '<div class="page-jump">';
            html += '<span class="page-label">Page:</span>';
            html += '<select id="pageSelect" onchange="goToPage(this.value)" class="page-select">';
            for (var p = 1; p <= searchResults.totalPages; p++) {
                var selected = (p === page) ? ' selected' : '';
                html += '<option value="' + p + '"' + selected + '>' + p + '</option>';
            }
            html += '</select>';
            html += '<span class="page-total">of ' + searchResults.totalPages + '</span>';
            html += '</div>';
            html += '</div>';

            html += '<form id="waveForm" method="POST" action="' + getSuiteletUrl('create_wave') + '">';
            html += '<input type="hidden" name="location_id" value="' + filters.location_id + '">';

            // Wave Configuration Section
            html += '<div class="wave-config">';
            html += '<div class="config-row">';
            html += '<div class="config-item">';
            html += '<label class="config-label">Wave Type</label>';
            html += '<select name="wave_type" id="wave_type" class="config-select">';
            html += '<option value="1" selected>Sales Order</option>';
            html += '<option value="2">Transfer Order</option>';
            html += '<option value="3">Work Order</option>';
            html += '</select>';
            html += '</div>';
            html += '<div class="config-item">';
            html += '<label class="config-label">Picking Type</label>';
            html += '<select name="picking_type" id="picking_type" class="config-select">';
            html += '<option value="1" selected>Single Order</option>';
            html += '<option value="2">Multi Order</option>';
            html += '</select>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            if (searchResults.orders.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">📭</div>';
                html += '<h2>No Orders Found</h2>';
                html += '<p>No orders match your search criteria.</p>';
                html += '<a href="' + getSuiteletUrl('filters') + '" class="btn btn-primary">Modify Filters</a>';
                html += '</div>';
            } else {
                html += '<div class="results-list">';
                html += '<div class="table-responsive">';
                html += '<table class="results-table">';
                html += '<thead><tr>';
                html += '<th class="col-check"><input type="checkbox" id="selectAllTable" onchange="toggleSelectAll(this)"></th>';
                html += '<th class="col-sr">Sr</th>';
                html += '<th class="col-so">SO #</th>';
                html += '<th class="col-customer">Customer</th>';
                html += '<th class="col-item">Item</th>';
                html += '<th class="col-qty">Total Qty</th>';
                html += '<th class="col-qty">Committed</th>';
                html += '<th class="col-qty">Picked</th>';
                html += '<th class="col-qty">Available to Pick</th>';
                html += '<th class="col-date">Est. Ship</th>';
                html += '<th class="col-type">Type</th>';
                html += '</tr></thead>';
                html += '<tbody>';

                var srNo = ((page - 1) * PAGE_SIZE) + 1;
                var currentSO = null;
                var soColorIndex = 0;
                var soLineCount = {};
                var today = new Date();
                today.setHours(0, 0, 0, 0);

                // Count lines per SO first
                searchResults.orders.forEach(function(line) {
                    soLineCount[line.soId] = (soLineCount[line.soId] || 0) + 1;
                });

                searchResults.orders.forEach(function(line) {
                    var isFirstLineOfSO = (currentSO !== line.soId);
                    if (isFirstLineOfSO) {
                        currentSO = line.soId;
                        soColorIndex++;
                    }
                    var rowClass = (soColorIndex % 2 === 0) ? 'so-group-even' : 'so-group-odd';
                    if (isFirstLineOfSO) rowClass += ' so-first-row';

                    // Date color coding
                    var dateClass = '';
                    var estShipDisplay = '-';
                    if (line.estShipDate) {
                        var shipDate = new Date(line.estShipDate);
                        shipDate.setHours(0, 0, 0, 0);
                        var diffDays = Math.ceil((shipDate - today) / (1000 * 60 * 60 * 24));
                        if (diffDays < 0) {
                            dateClass = 'date-overdue';
                        } else if (diffDays === 0) {
                            dateClass = 'date-today';
                        } else if (diffDays <= 2) {
                            dateClass = 'date-soon';
                        }
                        estShipDisplay = line.estShipDate;
                    }

                    html += '<tr class="' + rowClass + '" data-so="' + line.soId + '">';
                    html += '<td class="col-check" data-label="Select"><input type="checkbox" name="lines" class="line-checkbox" data-so="' + line.soId + '" value="' + line.lineKey + '"></td>';
                    html += '<td class="col-sr" data-label="Sr">' + srNo + '</td>';

                    if (isFirstLineOfSO) {
                        html += '<td class="col-so so-cell" data-label="SO#">';
                        html += '<div class="so-header-row">';
                        html += '<input type="checkbox" class="so-checkbox" data-so="' + line.soId + '" onchange="toggleSOLines(this)" title="Select all lines for this SO">';
                        html += '<div class="so-info">';
                        html += '<a href="/app/accounting/transactions/salesord.nl?id=' + line.soId + '" target="_blank">' + line.soNumber + '</a>';
                        html += '<span class="so-line-count">' + soLineCount[line.soId] + ' items</span>';
                        html += '</div></div></td>';
                        html += '<td class="col-customer" data-label="Customer">' + line.customerName + '</td>';
                    } else {
                        html += '<td class="col-so" data-label="SO#"></td>';
                        html += '<td class="col-customer" data-label="Customer"></td>';
                    }

                    html += '<td class="col-item" data-label="Item"><span class="item-text">' + line.itemName + '</span><span class="line-badge">L' + line.lineNum + '</span></td>';
                    html += '<td class="col-qty" data-label="Total Qty"><span class="qty-badge" style="background:#e2e8f0;color:#475569;">' + line.orderQty + '</span></td>';
                    html += '<td class="col-qty" data-label="Committed"><span class="qty-badge" style="background:#dbeafe;color:#1d4ed8;">' + line.committedQty + '</span></td>';
                    html += '<td class="col-qty" data-label="Picked"><span class="qty-badge" style="background:#dcfce7;color:#16a34a;">' + (line.pickedQtyFromTasks || 0) + '</span></td>';
                    html += '<td class="col-qty" data-label="Available to Pick"><span class="qty-badge">' + line.availableQty + '</span></td>';
                    html += '<td class="col-date ' + dateClass + '" data-label="Est. Ship">' + estShipDisplay + '</td>';
                    html += '<td class="col-type" data-label="Type">';
                    if (line.isSerialized) {
                        html += '<span class="serial-badge">Serial</span>';
                    }
                    if (!line.isInventoryItem) {
                        html += '<span class="noninv-badge">Non-Inv</span>';
                    }
                    if (line.isInventoryItem && !line.isSerialized) {
                        html += '<span class="inv-badge">Inv</span>';
                    }
                    html += '</td>';
                    html += '</tr>';
                    srNo++;
                });

                html += '</tbody></table>';
                html += '</div>';
                html += '</div>';
            }

            html += '</form>';

            // Pagination
            if (searchResults.totalPages > 1) {
                html += '<div class="pagination">';
                if (page > 1) {
                    html += '<a href="javascript:void(0)" onclick="goToPage(' + (page - 1) + ')" class="btn btn-secondary btn-sm">Prev</a>';
                }

                // Show page numbers
                var startPage = Math.max(1, page - 2);
                var endPage = Math.min(searchResults.totalPages, page + 2);

                if (startPage > 1) {
                    html += '<a href="javascript:void(0)" onclick="goToPage(1)" class="btn btn-page">1</a>';
                    if (startPage > 2) html += '<span class="page-ellipsis">...</span>';
                }

                for (var i = startPage; i <= endPage; i++) {
                    var activeClass = (i === page) ? ' btn-page-active' : '';
                    html += '<a href="javascript:void(0)" onclick="goToPage(' + i + ')" class="btn btn-page' + activeClass + '">' + i + '</a>';
                }

                if (endPage < searchResults.totalPages) {
                    if (endPage < searchResults.totalPages - 1) html += '<span class="page-ellipsis">...</span>';
                    html += '<a href="javascript:void(0)" onclick="goToPage(' + searchResults.totalPages + ')" class="btn btn-page">' + searchResults.totalPages + '</a>';
                }

                if (page < searchResults.totalPages) {
                    html += '<a href="javascript:void(0)" onclick="goToPage(' + (page + 1) + ')" class="btn btn-secondary btn-sm">Next</a>';
                }
                html += '</div>';
            }

            // Fixed Action Bar
            if (searchResults.orders.length > 0) {
                html += '<div class="action-bar">';
                html += '<button type="button" class="btn btn-secondary" onclick="clearSelections()">Clear Selections</button>';
                html += '<span class="selected-count" id="selectedCount">0 lines selected</span>';
                html += '<button type="button" class="btn btn-primary btn-lg btn-disabled" id="createBatchBtn" onclick="createBatch()" disabled>Create Batch</button>';
                html += '</div>';
            }

            // JavaScript for selections persistence and pagination
            html += '<script>';
            html += 'var STORAGE_KEY = "wms_picking_selections";';

            // Load saved selections on page load
            html += 'function loadSelections() {';
            html += '  try {';
            html += '    var saved = sessionStorage.getItem(STORAGE_KEY);';
            html += '    var selections = saved ? JSON.parse(saved) : [];';
            html += '    document.querySelectorAll(".line-checkbox").forEach(function(cb) {';
            html += '      if (selections.indexOf(cb.value) > -1) cb.checked = true;';
            html += '    });';
            html += '    updateSOCheckboxes();';
            html += '    updateButtonState(selections.length);';
            html += '  } catch(e) { console.log(e); }';
            html += '}';

            // Update button state without saving
            html += 'function updateButtonState(count) {';
            html += '  var el = document.getElementById("selectedCount");';
            html += '  var btn = document.getElementById("createBatchBtn");';
            html += '  if (el) el.textContent = count + " lines selected";';
            html += '  if (btn) {';
            html += '    if (count > 0) {';
            html += '      btn.disabled = false;';
            html += '      btn.classList.remove("btn-disabled");';
            html += '    } else {';
            html += '      btn.disabled = true;';
            html += '      btn.classList.add("btn-disabled");';
            html += '    }';
            html += '  }';
            html += '}';

            // Save selections before page change
            html += 'function saveSelections() {';
            html += '  try {';
            html += '    var saved = sessionStorage.getItem(STORAGE_KEY);';
            html += '    var selections = saved ? JSON.parse(saved) : [];';
            html += '    document.querySelectorAll(".line-checkbox").forEach(function(cb) {';
            html += '      var idx = selections.indexOf(cb.value);';
            html += '      if (cb.checked && idx === -1) selections.push(cb.value);';
            html += '      if (!cb.checked && idx > -1) selections.splice(idx, 1);';
            html += '    });';
            html += '    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(selections));';
            html += '  } catch(e) { console.log(e); }';
            html += '}';

            // Go to page
            html += 'function goToPage(p) {';
            html += '  saveSelections();';
            html += '  window.location.href = "' + getSuiteletUrl('results', {}) + '&page=" + p;';
            html += '}';

            // Toggle all checkboxes
            html += 'function toggleSelectAll(el) {';
            html += '  document.querySelectorAll(".line-checkbox, .so-checkbox").forEach(function(cb) { cb.checked = el.checked; });';
            html += '  updateSelectedCount();';
            html += '}';

            // Toggle all lines for a specific SO
            html += 'function toggleSOLines(el) {';
            html += '  var soId = el.dataset.so;';
            html += '  var isChecked = el.checked;';
            html += '  document.querySelectorAll(".line-checkbox[data-so=\\"" + soId + "\\"]").forEach(function(cb) { cb.checked = isChecked; });';
            html += '  updateSelectedCount();';
            html += '}';

            // Update SO checkbox state based on line checkboxes
            html += 'function updateSOCheckboxes() {';
            html += '  document.querySelectorAll(".so-checkbox").forEach(function(soCb) {';
            html += '    var soId = soCb.dataset.so;';
            html += '    var lines = document.querySelectorAll(".line-checkbox[data-so=\\"" + soId + "\\"]");';
            html += '    var checkedLines = document.querySelectorAll(".line-checkbox[data-so=\\"" + soId + "\\"]:checked");';
            html += '    soCb.checked = (lines.length > 0 && lines.length === checkedLines.length);';
            html += '    soCb.indeterminate = (checkedLines.length > 0 && checkedLines.length < lines.length);';
            html += '  });';
            html += '}';

            // Update selected count (total from all pages)
            html += 'function updateSelectedCount() {';
            html += '  saveSelections();';
            html += '  var saved = sessionStorage.getItem(STORAGE_KEY);';
            html += '  var selections = saved ? JSON.parse(saved) : [];';
            html += '  updateButtonState(selections.length);';
            html += '}';

            // Track checkbox changes
            html += 'document.addEventListener("change", function(e) {';
            html += '  if (e.target.classList.contains("line-checkbox")) {';
            html += '    updateSOCheckboxes();';
            html += '    updateSelectedCount();';
            html += '  }';
            html += '});';

            // Create batch
            html += 'function createBatch() {';
            html += '  try {';
            html += '    console.log("createBatch called");';
            html += '    saveSelections();';
            html += '    var saved = sessionStorage.getItem(STORAGE_KEY);';
            html += '    console.log("Saved selections:", saved);';
            html += '    var selections = saved ? JSON.parse(saved) : [];';
            html += '    console.log("Parsed selections:", selections);';
            html += '    if (selections.length === 0) {';
            html += '      var currentChecked = document.querySelectorAll(".line-checkbox:checked");';
            html += '      console.log("No saved selections, checked boxes:", currentChecked.length);';
            html += '      if (currentChecked.length === 0) {';
            html += '        alert("Please select at least one line to create a batch.");';
            html += '        return;';
            html += '      }';
            html += '      currentChecked.forEach(function(cb) { selections.push(cb.value); });';
            html += '    }';
            html += '    console.log("Final selections to submit:", selections);';
            html += '    if (!confirm("Create batch with " + selections.length + " lines?")) return;';
            html += '    var form = document.getElementById("waveForm");';
            html += '    console.log("Form found:", form);';
            html += '    console.log("Form action:", form.action);';
            html += '    console.log("Form method:", form.method);';
            html += '    var inp = document.createElement("input");';
            html += '    inp.type = "hidden";';
            html += '    inp.name = "lines_json";';
            html += '    inp.value = JSON.stringify(selections);';
            html += '    form.appendChild(inp);';
            html += '    console.log("Submitting lines_json:", inp.value);';
            html += '    sessionStorage.removeItem(STORAGE_KEY);';
            // html += '    alert("Submitting form to: " + form.action);';
            html += '    form.submit();';
            html += '  } catch(e) {';
            html += '    console.error("createWave error:", e);';
            html += '    alert("Error: " + e.message);';
            html += '  }';
            html += '}';

            // Clear all selections
            html += 'function clearSelections() {';
            html += '  sessionStorage.removeItem(STORAGE_KEY);';
            html += '  document.querySelectorAll(".line-checkbox, #selectAllTable").forEach(function(cb) { cb.checked = false; });';
            html += '  updateButtonState(0);';
            html += '}';

            // Load on page ready
            html += 'document.addEventListener("DOMContentLoaded", loadSelections);';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        // ==================== SEARCH EXECUTION ====================

        function executeSearch(filters, page) {
            var results = {
                orders: [],
                totalOrders: 0,
                totalLines: 0,
                totalQty: 0,
                totalPages: 1
            };

            try {
                // Step 1: Get waved and picked quantities from Pick Tasks
                var wavedMap = pickingUtils.getWavedQuantities(filters.location_id);
                var pickedMap = pickingUtils.getPickedQuantities(filters.location_id);

                log.debug("wavedMap",wavedMap)
                log.debug("pickedMap",pickedMap)


                // Step 2: Build SO search filters
                var searchFilters = [];

                if (filters.location_id) {
                    searchFilters.push(['location', 'anyof', filters.location_id]);
                    searchFilters.push('AND');
                }

                searchFilters.push(['mainline', 'is', 'F']);
                searchFilters.push('AND');
                searchFilters.push(['taxline', 'is', 'F']);
                searchFilters.push('AND');
                searchFilters.push(['shipping', 'is', 'F']);
                searchFilters.push('AND');
                searchFilters.push(['cogs', 'is', 'F']);
                searchFilters.push('AND');
                // Include items with qty to pick: committed > 0 OR (quantity > 0 for non-inventory)
                // Filter: Pick qty > 0
                // Inventory items: committed > 0 AND (committed + shipped - picked) > 0
                // Non-inventory items: (quantity - shipped) > 0
                searchFilters.push([
                    [
                        ['item.type', 'anyof', ['InvtPart', 'Assembly', 'Kit']],
                        'AND',
                        ['quantitycommitted', 'greaterthan', 0],
                        'AND',
                        ['formulanumeric: NVL({quantitycommitted},0)+NVL({quantityshiprecv},0)-NVL({quantitypicked},0)', 'greaterthan', 0]
                    ],
                    'OR',
                    [
                        ['item.type', 'noneof', ['InvtPart', 'Assembly', 'Kit']],
                        'AND',
                        ['formulanumeric: NVL({quantity},0) - NVL({quantityshiprecv},0)', 'greaterthan', 0]
                    ]
                ]);

                log.debug("filtersfiltersfilters",filters)
                // // Status filter - default to both if neither selected
                var hasPending = filters.status_pending;
                var hasPartial = filters.status_partial;

                // If neither is selected, show both by default
                if (!hasPending && !hasPartial) {
                    hasPending = true;
                    hasPartial = true;
                }
                log.debug("hasPending",hasPending)
                log.debug("hasPartial",hasPartial)


                searchFilters.push('AND');
                if (hasPending && hasPartial) {
                    // B=Pending Fulfillment, D=Partially Fulfilled, E=Pending Billing/Partially Fulfilled
                    searchFilters.push(['status', 'anyof', ['SalesOrd:B', 'SalesOrd:D', 'SalesOrd:E']]);
                } else if (hasPending) {
                    searchFilters.push(['status', 'anyof', 'SalesOrd:B']);
                } else if (hasPartial) {
                    // D=Partially Fulfilled, E=Pending Billing/Partially Fulfilled
                    searchFilters.push(['status', 'anyof', ['SalesOrd:D', 'SalesOrd:E']]);
                }

                if (filters.customers && filters.customers.length > 0) {
                    searchFilters.push('AND');
                    searchFilters.push(['entity', 'anyof', filters.customers]);
                }

                if (filters.ship_date_from) {
                    searchFilters.push('AND');
                    searchFilters.push(['shipdate', 'onorafter', filters.ship_date_from]);
                }
                if (filters.ship_date_to) {
                    searchFilters.push('AND');
                    searchFilters.push(['shipdate', 'onorbefore', filters.ship_date_to]);
                }

                if (filters.est_ship_from) {
                    searchFilters.push('AND');
                    searchFilters.push(['custcol_emea_estshipdate', 'onorafter', filters.est_ship_from]);
                }
                if (filters.est_ship_to) {
                    searchFilters.push('AND');
                    searchFilters.push(['custcol_emea_estshipdate', 'onorbefore', filters.est_ship_to]);
                }

                if (filters.is_serialized) {
                    searchFilters.push('AND');
                    searchFilters.push(['item.isserialitem', 'is', 'T']);
                }

                if (filters.items && filters.items.length > 0) {
                    searchFilters.push('AND');
                    searchFilters.push(['item', 'anyof', filters.items]);
                }

                if (filters.ship_method) {
                    searchFilters.push('AND');
                    searchFilters.push(['shipmethod', 'anyof', filters.ship_method]);
                }

                if (filters.order_date_from) {
                    searchFilters.push('AND');
                    searchFilters.push(['trandate', 'onorafter', filters.order_date_from]);
                }
                if (filters.order_date_to) {
                    searchFilters.push('AND');
                    searchFilters.push(['trandate', 'onorbefore', filters.order_date_to]);
                }
                searchFilters.push('AND');
                searchFilters.push(['internalid', 'anyof', [118891,86527,75063]]);

                log.debug('Picking Search Filters', JSON.stringify(searchFilters));

                var soSearch = search.create({
                    type: search.Type.SALES_ORDER,
                    filters: searchFilters,
                    columns: [
                        search.createColumn({name: 'internalid'}),
                        search.createColumn({name: 'tranid', sort: search.Sort.ASC}),
                        search.createColumn({name: 'entity'}),
                        search.createColumn({name: 'shipdate'}),
                        search.createColumn({name: 'line'}),
                        search.createColumn({name: 'item'}),
                        search.createColumn({name: 'quantity'}),
                        search.createColumn({name: 'quantitycommitted'}),
                        search.createColumn({name: 'quantityshiprecv'}),
                        search.createColumn({name: 'quantitypicked'}),
                        search.createColumn({name: 'isserialitem', join: 'item'}),
                        search.createColumn({name: 'type', join: 'item'}),
                        search.createColumn({name: 'custcol_emea_estshipdate'}),
                        search.createColumn({name: 'salesdescription', join: 'item'})
                    ]
                });

                var pagedData = soSearch.runPaged({pageSize: PAGE_SIZE});
                results.totalPages = pagedData.pageRanges.length || 1;

                log.debug('Picking Search', 'Total pages: ' + results.totalPages + ', Requested page: ' + page);

                // Calculate totals (always recalculate for accuracy)
                var uniqueOrders = {};
                pagedData.pageRanges.forEach(function(pageRange) {
                    var pg = pagedData.fetch({index: pageRange.index});
                    pg.data.forEach(function(result) {
                        var soId = result.getValue('internalid');
                        var lineNum = result.getValue('line');
                        var lineKey = soId + '_' + lineNum;

                        var committedQty = parseFloat(result.getValue('quantitycommitted')) || 0;
                        var orderQty = parseFloat(result.getValue('quantity')) || 0;
                        var shippedQty = parseFloat(result.getValue('quantityshiprecv')) || 0;
                        var pickedQty = parseFloat(result.getValue('quantitypicked')) || 0;
                        var wavedQty = wavedMap[lineKey] || 0;

                        var itemType = result.getValue({name: 'type', join: 'item'});
                        var isInventoryItem = (itemType === 'InvtPart' || itemType === 'Assembly' || itemType === 'Kit');

                        // Inventory: (committed + shipped - picked) - waved
                        // Non-inventory: (quantity - shipped) - waved
                        var baseQty = isInventoryItem ? (committedQty + shippedQty - pickedQty) : (orderQty - shippedQty);
                        var availableQty = baseQty - wavedQty;

                        // Only count valid lines with availableQty > 0
                        if (availableQty > 0) {
                            uniqueOrders[soId] = true;
                            results.totalLines++;
                            results.totalQty += availableQty;
                        }
                    });
                });
                results.totalOrders = Object.keys(uniqueOrders).length;
                log.debug('Search Totals', 'Orders: ' + results.totalOrders + ', Lines: ' + results.totalLines + ', Qty: ' + results.totalQty + ', Pages: ' + results.totalPages);

                // Fetch current page data
                if (page >= 1 && page <= pagedData.pageRanges.length) {
                    var currentPage = pagedData.fetch({index: page - 1});
                    log.debug('Page Data', 'Page ' + page + ' has ' + currentPage.data.length + ' results');

                    currentPage.data.forEach(function(result) {
                        var soId = result.getValue('internalid');
                        var lineNum = result.getValue('line');
                        var lineKey = soId + '_' + lineNum;

                        var committedQty = parseFloat(result.getValue('quantitycommitted')) || 0;
                        var orderQty = parseFloat(result.getValue('quantity')) || 0;
                        var shippedQty = parseFloat(result.getValue('quantityshiprecv')) || 0;
                        var pickedQty = parseFloat(result.getValue('quantitypicked')) || 0;
                        var wavedQty = wavedMap[lineKey] || 0;
                        var pickedQtyFromTasks = pickedMap[lineKey] || 0;

                        var itemType = result.getValue({name: 'type', join: 'item'});
                        var isInventoryItem = (itemType === 'InvtPart' || itemType === 'Assembly' || itemType === 'Kit');

                        // Inventory: (committed + shipped - picked) - waved
                        // Non-inventory: (quantity - shipped) - waved
                        var baseQty = isInventoryItem ? (committedQty + shippedQty - pickedQty) : (orderQty - shippedQty);
                        var availableQty = baseQty - wavedQty;

                        // Skip fully waved/picked items
                        if (availableQty <= 0) return;

                        results.orders.push({
                            soId: soId,
                            soNumber: result.getValue('tranid'),
                            customerId: result.getValue('entity'),
                            customerName: result.getText('entity'),
                            shipDate: result.getValue('shipdate'),
                            lineNum: lineNum,
                            lineKey: lineKey,
                            itemId: result.getValue('item'),
                            itemName: result.getText('item'),
                            itemDescription: result.getValue({name: 'salesdescription', join: 'item'}) || '',
                            orderQty: orderQty,
                            committedQty: committedQty,
                            shippedQty: shippedQty,
                            pickedQty: pickedQty,
                            pickedQtyFromTasks: pickedQtyFromTasks,
                            wavedQty: wavedQty,
                            availableQty: availableQty,
                            pickQty: availableQty, // For backward compatibility
                            isInventoryItem: isInventoryItem,
                            isSerialized: result.getValue({name: 'isserialitem', join: 'item'}) === true || result.getValue({name: 'isserialitem', join: 'item'}) === 'T',
                            estShipDate: result.getValue('custcol_emea_estshipdate')
                        });
                    });

                    log.debug('Page Results', 'Page ' + page + ' returned ' + results.orders.length + ' valid orders');
                } else {
                    log.debug('Page Error', 'Page ' + page + ' is out of range (1-' + pagedData.pageRanges.length + ')');
                }

            } catch(e) {
                log.error('Search Error', e);
            }

            return results;
        }

        // ==================== WAVE CREATION ====================

        /**
         * Create wave from selected lines
         */
        function createWave(request, response) {
            log.debug('createWave START', 'Method: ' + request.method);

            var params = request.parameters;
            var locationId = params.location_id;
            var waveType = params.wave_type || '1';
            var pickingType = params.picking_type || '1';

            // Get lines from JSON string
            var linesJson = params.lines_json;
            var lines = [];

            if (linesJson) {
                try {
                    lines = JSON.parse(linesJson);
                } catch(e) {
                    log.error('Parse lines_json error', e);
                }
            }

            // Fallback to old method
            if (lines.length === 0 && params.lines) {
                lines = Array.isArray(params.lines) ? params.lines : [params.lines];
            }

            log.debug('createWave Params', JSON.stringify({
                location: locationId,
                waveType: waveType,
                pickingType: pickingType,
                linesCount: lines.length,
                lines: lines
            }));

            // Validate
            if (!lines || lines.length === 0) {
                response.write('<script>alert("No lines selected");history.back();</script>');
                return;
            }

            log.debug('Create Wave', 'Lines: ' + lines.length + ', Location: ' + locationId + ', Wave Type: ' + waveType + ', Picking Type: ' + pickingType);

            // Parse line data and get SO details
            var lineData = [];
            var soIds = [];
            lines.forEach(function(lineKey) {
                var parts = lineKey.split('_');
                if (parts.length === 2) {
                    var soId = parts[0];
                    var lineNum = parts[1];
                    lineData.push({soId: soId, lineNum: lineNum, lineKey: lineKey});
                    if (soIds.indexOf(soId) === -1) soIds.push(soId);
                }
            });

            // Check if large wave - use Map/Reduce
            if (lineData.length > LARGE_WAVE_THRESHOLD) {
                createLargeWave(response, locationId, waveType, pickingType, lineData);
                return;
            }

            // Get line details from session cache
            var filters = getSession('picking_filters');
            var wavedMap = pickingUtils.getWavedQuantities(locationId);

            try {
                // Fetch SO line details
                var soLineDetails = pickingUtils.getSOLineDetails(soIds, lineData, wavedMap);

                // Create batch with pick tasks using setSublistValue
                var batch = record.create({type: 'customrecord_wms_pick_batch'});

                // Set header fields
                batch.setValue({fieldId: 'custrecord_wpb_batch_number', value: pickingUtils.generateBatchNumber()});
                batch.setValue({fieldId: 'custrecord_wpb_location', value: locationId});
                batch.setValue({fieldId: 'custrecord_wpb_wave_type', value: waveType});
                batch.setValue({fieldId: 'custrecord_wpb_picking_type', value: pickingType});
                batch.setValue({fieldId: 'custrecord_wpb_status', value: '1'}); // Pending
                batch.setValue({fieldId: 'custrecord_wpb_created_by', value: runtime.getCurrentUser().id});
                batch.setValue({fieldId: 'custrecord_wpb_created_date', value: new Date()});

                var totalQty = 0;
                var lineIndex = 0;
                var sublistId = 'recmachcustrecord_wpt_batch';

                // Add pick task lines using setSublistValue
                soLineDetails.forEach(function(line) {
                    if (line.availableQty <= 0) return;

                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_sales_order', line: lineIndex, value: line.soId});
                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_location', line: lineIndex, value: locationId});

                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_so_line', line: lineIndex, value: line.lineNum});
                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_item', line: lineIndex, value: line.itemId});
                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_item_description', line: lineIndex, value: line.itemDescription || ''});
                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_pick_qty', line: lineIndex, value: line.availableQty});
                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_picked_qty', line: lineIndex, value: 0});
                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_status', line: lineIndex, value: '1'}); // Pending
                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_customer', line: lineIndex, value: line.customerId});
                    if (line.estShipDate) {
                        batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_est_ship_date', line: lineIndex, value: new Date(line.estShipDate)});
                    }
                    batch.setSublistValue({sublistId: sublistId, fieldId: 'custrecord_wpt_is_serialized', line: lineIndex, value: line.isSerialized});

                    totalQty += line.availableQty;
                    lineIndex++;
                });

                // Set totals
                batch.setValue({fieldId: 'custrecord_wpb_total_lines', value: lineIndex});
                batch.setValue({fieldId: 'custrecord_wpb_total_qty', value: totalQty});

                // Save batch (creates header and all pick tasks in one operation)
                var batchId = batch.save();

                log.audit('Wave Created', 'Batch ID: ' + batchId + ', Lines: ' + lineIndex + ', Total Qty: ' + totalQty);

                // Redirect to batch created page with options
                response.write('<script>window.location.href="' + getSuiteletUrl('batch_created', {batch_id: batchId}) + '";</script>');

            } catch(e) {
                log.error('Create Wave Error', e);
                response.write(getHeader('Error', true) +
                    '<div class="error-page"><div class="error-icon">⚠️</div>' +
                    '<h2>Failed to create wave</h2><p>' + e.message + '</p>' +
                    '<a href="' + getSuiteletUrl('results', {page: 1}) + '" class="btn btn-primary">Back to Results</a></div>' +
                    getFooter());
            }
        }

        /**
         * Create large wave using Map/Reduce
         */
        function createLargeWave(response, locationId, waveType, pickingType, lineData) {
            try {
                // Create batch header first (without lines)
                var batch = record.create({type: 'customrecord_wms_pick_batch'});
                batch.setValue({fieldId: 'custrecord_wpb_batch_number', value: pickingUtils.generateBatchNumber()});
                batch.setValue({fieldId: 'custrecord_wpb_location', value: locationId});
                batch.setValue({fieldId: 'custrecord_wpb_wave_type', value: waveType});
                batch.setValue({fieldId: 'custrecord_wpb_picking_type', value: pickingType});
                batch.setValue({fieldId: 'custrecord_wpb_status', value: '102'}); // Processing
                batch.setValue({fieldId: 'custrecord_wpb_created_by', value: runtime.getCurrentUser().id});
                batch.setValue({fieldId: 'custrecord_wpb_created_date', value: new Date()});
                batch.setValue({fieldId: 'custrecord_wpb_total_lines', value: lineData.length});
                var batchId = batch.save();

                // Store line data in cache for M/R script
                var pickingCache = getCache();
                pickingCache.put({
                    key: 'wave_data_' + batchId,
                    value: JSON.stringify({
                        batchId: batchId,
                        locationId: locationId,
                        lines: lineData
                    }),
                    ttl: 3600 // 1 hour
                });

                // Trigger Map/Reduce script
                var mrTask = task.create({
                    taskType: task.TaskType.MAP_REDUCE,
                    scriptId: 'customscript_wms_wave_mr',
                    deploymentId: 'customdeploy_wms_wave_mr',
                    params: {
                        custscript_wms_wave_batch_id: batchId
                    }
                });
                var taskId = mrTask.submit();

                log.audit('Large Wave M/R Started', 'Batch: ' + batchId + ', Task: ' + taskId + ', Lines: ' + lineData.length);

                // Redirect to loading page
                response.write('<script>window.location.href="' + getSuiteletUrl('loading', {batch_id: batchId, task_id: taskId}) + '";</script>');

            } catch(e) {
                log.error('Create Large Wave Error', e);
                response.write(getHeader('Error', true) +
                    '<div class="error-page"><div class="error-icon">⚠️</div>' +
                    '<h2>Failed to start wave creation</h2><p>' + e.message + '</p>' +
                    '<a href="' + getSuiteletUrl('results', {page: 1}) + '" class="btn btn-primary">Back to Results</a></div>' +
                    getFooter());
            }
        }

        /**
         * Render loading page for large wave processing
         */
        function renderLoadingPage(response, params) {
            var batchId = params.batch_id;
            var taskId = params.task_id;

            var html = getHeader('Creating Wave', false);

            html += '<div class="loading-container">';
            html += '<div class="loading-spinner"></div>';
            html += '<h2>Creating Wave</h2>';
            html += '<p class="loading-subtitle">Processing your pick tasks...</p>';
            html += '<div class="progress-container">';
            html += '<div class="progress-bar"><div class="progress-fill" id="progressFill" style="width:0%"></div></div>';
            html += '<p class="progress-text"><span id="progressCount">0</span> / <span id="totalCount">-</span> lines created</p>';
            html += '</div>';
            html += '<p class="loading-status" id="statusText">Initializing...</p>';
            html += '</div>';

            // JavaScript to poll progress
            html += '<script>';
            html += 'var batchId = "' + batchId + '";';
            html += 'var checkInterval = setInterval(checkProgress, 2000);';
            html += 'checkProgress();'; // Check immediately

            html += 'function checkProgress() {';
            html += '  fetch("' + getSuiteletUrl('check_progress') + '&batch_id=" + batchId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      document.getElementById("progressCount").textContent = data.created;';
            html += '      document.getElementById("totalCount").textContent = data.total;';
            html += '      var pct = data.total > 0 ? Math.round((data.created / data.total) * 100) : 0;';
            html += '      document.getElementById("progressFill").style.width = pct + "%";';
            html += '      document.getElementById("statusText").textContent = data.statusText;';
            html += '      if (data.status === "complete") {';
            html += '        clearInterval(checkInterval);';
            html += '        document.getElementById("statusText").textContent = "Wave created successfully! Redirecting...";';
            html += '        setTimeout(function() {';
            html += '          window.location.href = "' + getSuiteletUrl('picking') + '&batch_id=" + batchId;';
            html += '        }, 1500);';
            html += '      } else if (data.status === "error") {';
            html += '        clearInterval(checkInterval);';
            html += '        document.getElementById("statusText").textContent = "Error: " + data.error;';
            html += '      }';
            html += '    })';
            html += '    .catch(function(e) { console.log(e); });';
            html += '}';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Check wave creation progress (for loading page polling)
         */
        function checkWaveProgress(response, params) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});

            var batchId = params.batch_id;
            var result = {
                created: 0,
                total: 0,
                status: 'processing',
                statusText: 'Processing...'
            };

            try {
                // Get batch info
                var batch = record.load({type: 'customrecord_wms_pick_batch', id: batchId});
                var status = batch.getValue('custrecord_wpb_status');
                result.total = parseInt(batch.getValue('custrecord_wpb_total_lines')) || 0;

                // Count created pick tasks
                var countSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: [['custrecord_wpt_batch', 'anyof', batchId]],
                    columns: [search.createColumn({name: 'internalid', summary: search.Summary.COUNT})]
                });

                countSearch.run().each(function(r) {
                    result.created = parseInt(r.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });

                // Check status
                if (status === '1') { // Pending - means M/R is done
                    result.status = 'complete';
                    result.statusText = 'Complete!';
                } else if (status === '4') { // Cancelled/Error
                    result.status = 'error';
                    result.statusText = 'Wave creation failed';
                } else {
                    result.statusText = 'Creating pick tasks... (' + result.created + '/' + result.total + ')';
                }

            } catch(e) {
                log.error('Check Progress Error', e);
                result.status = 'error';
                result.error = e.message;
            }

            response.write(JSON.stringify(result));
        }

        // ==================== PICKING SCREEN ====================

        /**
         * Render main picking screen (list of orders in batch)
         */
        function renderPickingScreen(response, params) {
            var batchId = params.batch_id;
            var location = getCurrentLocation(params);

            if (!batchId) {
                // Redirect to landing page instead of filters when no batch_id
                response.write('<script>window.location.href="' + getSuiteletUrl('landing', {location_id: location.id, location_name: location.name}) + '";</script>');
                return;
            }

            // Load batch
            var batch = record.load({type: 'customrecord_wms_pick_batch', id: batchId});
            var batchNumber = batch.getValue('custrecord_wpb_batch_number');
            var pickingType = batch.getText('custrecord_wpb_picking_type');
            var batchStatus = batch.getValue('custrecord_wpb_status');

            var html = getHeader('Picking', true);

            // Back to batch list link
            html += '<div style="padding:12px 16px;">';
            html += '<a href="' + getSuiteletUrl('batch_list', {location_id: location.id, location_name: location.name}) + '" style="color:#3b82f6;text-decoration:none;font-size:14px;">← Back to Batch List</a>';
            html += '</div>';

            // Batch Header
            html += '<div class="batch-header">';
            html += '<div class="batch-info">';
            html += '<span class="batch-icon">📋</span>';
            html += '<div class="batch-details">';
            html += '<span class="batch-number">' + batchNumber + '</span>';
            html += '<span class="batch-type">' + pickingType + ' Picking</span>';
            html += '</div>';
            html += '</div>';
            html += '<div class="batch-status status-' + batchStatus + '">' + getBatchStatusText(batchStatus) + '</div>';
            html += '</div>';

            // Get orders from pick tasks
            var orders = pickingUtils.getOrdersFromBatch(batchId);

            // Progress Stats
            var totalOrders = Object.keys(orders).length;
            var completedOrders = 0;
            var totalTasks = 0;
            var completedTasks = 0;

            for (var soId in orders) {
                var order = orders[soId];
                totalTasks += order.tasks.length;
                var orderComplete = true;
                order.tasks.forEach(function(t) {
                    if (t.status === '3') completedTasks++; // Picked
                    else orderComplete = false;
                });
                if (orderComplete && order.tasks.length > 0) completedOrders++;
            }

            html += '<div class="stats-bar">';
            html += '<div class="stat-item">';
            html += '<span class="stat-value">' + completedOrders + '/' + totalOrders + '</span>';
            html += '<span class="stat-label">Orders</span>';
            html += '</div>';
            html += '<div class="stat-item">';
            html += '<span class="stat-value">' + completedTasks + '/' + totalTasks + '</span>';
            html += '<span class="stat-label">Items Picked</span>';
            html += '</div>';
            html += '<div class="stat-item">';
            html += '<span class="stat-value">' + Math.round((completedTasks / totalTasks) * 100 || 0) + '%</span>';
            html += '<span class="stat-label">Complete</span>';
            html += '</div>';
            html += '</div>';

            // Order List
            html += '<div class="order-list">';

            for (var soId in orders) {
                var order = orders[soId];
                var orderComplete = true;
                var pickedCount = 0;

                order.tasks.forEach(function(t) {
                    if (t.status === '3') pickedCount++;
                    else orderComplete = false;
                });

                var orderClass = orderComplete ? 'order-card complete' : 'order-card';
                var statusBadge = orderComplete ? '<span class="order-status-badge complete">Complete</span>' : '<span class="order-status-badge pending">' + pickedCount + '/' + order.tasks.length + ' picked</span>';

                html += '<a href="' + getSuiteletUrl('pick_order', {batch_id: batchId, so_id: soId}) + '" class="' + orderClass + '">';
                html += '<div class="order-main">';
                html += '<div class="order-header">';
                html += '<span class="order-number">' + order.soNumber + '</span>';
                html += statusBadge;
                html += '</div>';
                html += '<div class="order-customer">' + order.customerName + '</div>';
                html += '<div class="order-items">' + order.tasks.length + ' items to pick</div>';
                html += '</div>';
                html += '<div class="order-arrow">';
                if (orderComplete) {
                    html += '<span class="check-icon">✓</span>';
                } else {
                    html += '<span class="arrow-icon">→</span>';
                }
                html += '</div>';
                html += '</a>';
            }

            html += '</div>';

            // Complete Batch Button (if all done)
            if (completedTasks === totalTasks && totalTasks > 0) {
                html += '<div class="action-bar">';
                html += '<button type="button" class="btn btn-primary btn-lg" onclick="completeBatch()">Complete Batch</button>';
                html += '</div>';

                html += '<script>';
                html += 'function completeBatch() {';
                html += '  if (confirm("Mark this batch as complete?")) {';
                html += '    window.location.href = "' + getSuiteletUrl('complete_batch', {batch_id: batchId}) + '";';
                html += '  }';
                html += '}';
                html += '</script>';
            }

            html += getFooter();
            response.write(html);
        }

        /**
         * Render single order picking screen
         */
        function renderPickOrderScreen(response, params) {
            var batchId = params.batch_id;
            var soId = params.so_id;
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;
            var usePickCarton = location.usePickCarton === true;
            var useObBin = location.useObBin === true;
            log.debug('renderPickOrderScreen Settings', 'Location: ' + JSON.stringify(location) + ' | usePickCarton: ' + usePickCarton + ' | useObBin: ' + useObBin);

            if (!batchId || !soId) {
                response.write('<script>window.location.href="' + getSuiteletUrl('picking', {batch_id: batchId}) + '";</script>');
                return;
            }

            // Get tasks for this order
            var tasks = [];
            var soNumber = '';
            var customerName = '';

            var ptSearch = search.create({
                type: 'customrecord_wms_pick_task',
                filters: [
                    ['custrecord_wpt_batch', 'anyof', batchId],
                    'AND',
                    ['custrecord_wpt_sales_order', 'anyof', soId],
                    'AND',
                    ['custrecord_wpt_status', 'noneof', ['5']] // Exclude Cancelled tasks
                ],
                columns: [
                    'internalid',
                    'custrecord_wpt_so_line',
                    'custrecord_wpt_item',
                    'custrecord_wpt_item_description',
                    'custrecord_wpt_pick_qty',
                    'custrecord_wpt_picked_qty',
                    'custrecord_wpt_status',
                    'custrecord_wpt_est_ship_date',
                    'custrecord_wpt_is_serialized',
                    'custrecord_wpt_customer',
                    search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'})
                ]
            });

            var seenTaskIds = {};
            ptSearch.run().each(function(result) {
                var taskId = result.getValue('internalid');
                if (seenTaskIds[taskId]) return true;
                seenTaskIds[taskId] = true;

                if (!soNumber) {
                    soNumber = result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'});
                    customerName = result.getText('custrecord_wpt_customer');
                }

                var itemId = result.getValue('custrecord_wpt_item');

                // Get item inventory details (useBins, isInventory)
                var itemDetails = { useBins: false, isInventory: true };
                try {
                    var itemFields = search.lookupFields({
                        type: search.Type.ITEM,
                        id: itemId,
                        columns: ['type', 'usebins']
                    });
                    var itemType = itemFields.type ? itemFields.type[0].value : '';
                    itemDetails.isInventory = (itemType === 'InvtPart' || itemType === 'Assembly' || itemType === 'Kit');
                    itemDetails.useBins = itemFields.usebins === true || itemFields.usebins === 'T';
                } catch(e) { log.debug('Item lookup', e); }

                tasks.push({
                    taskId: taskId,
                    lineNum: result.getValue('custrecord_wpt_so_line'),
                    itemId: itemId,
                    itemName: result.getText('custrecord_wpt_item'),
                    itemDescription: result.getValue('custrecord_wpt_item_description'),
                    pickQty: parseFloat(result.getValue('custrecord_wpt_pick_qty')) || 0,
                    pickedQty: parseFloat(result.getValue('custrecord_wpt_picked_qty')) || 0,
                    status: result.getValue('custrecord_wpt_status'),
                    statusText: result.getText('custrecord_wpt_status'),
                    estShipDate: result.getValue('custrecord_wpt_est_ship_date'),
                    isSerialized: result.getValue('custrecord_wpt_is_serialized') === true || result.getValue('custrecord_wpt_is_serialized') === 'T',
                    useBins: itemDetails.useBins && itemDetails.isInventory,
                    isInventory: itemDetails.isInventory
                });

                return true;
            });

            // Check if location has bins enabled
            var locationHasBins = false;
            try {
                var locFields = search.lookupFields({
                    type: search.Type.LOCATION,
                    id: locationId,
                    columns: ['usesbins']
                });
                locationHasBins = locFields.usesbins === true || locFields.usesbins === 'T';
            } catch(e) { log.debug('Location lookup', e); }

            // Get outbound staging bins
            var stagingBins = [];
            try {
                var binSearch = search.create({
                    type: 'bin',
                    filters: [
                        ['location', 'anyof', locationId],
                        'AND',
                        ['custrecord_type', 'anyof', '5']
                    ],
                    columns: ['binnumber']
                });
                binSearch.run().each(function(result) {
                    stagingBins.push({ id: result.id, name: result.getValue('binnumber') });
                    return stagingBins.length < 50;
                });
            } catch(e) { log.error('Get staging bins', e); }

            var html = getHeader(soNumber, true);

            // ==================== STYLES ====================
            html += '<style>';
            html += '.pick-wizard { max-width: 100%; margin: 0 auto; }';
            html += '.top-bar { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: #f8fafc; border-bottom: 1px solid #e5e7eb; position: sticky; top: 0; z-index: 100; }';
            html += '.order-info { display: flex; flex-direction: column; }';
            html += '.order-num { font-weight: 700; font-size: 16px; color: #1e293b; }';
            html += '.order-customer { font-size: 13px; color: #64748b; }';
            html += '.btn-summary { display: flex; align-items: center; gap: 8px; padding: 8px 14px; background: #3b82f6; color: #fff; border: none; border-radius: 8px; font-size: 14px; cursor: pointer; }';
            html += '.btn-summary .badge { background: #fff; color: #3b82f6; padding: 2px 8px; border-radius: 12px; font-weight: 600; font-size: 12px; }';
            html += '.scan-page { display: none; padding: 16px; }';
            html += '.scan-page.active { display: block; }';
            html += '.scan-header { font-size: 14px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 16px; text-align: center; }';
            html += '.scan-body { background: #fff; border-radius: 12px; padding: 20px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }';
            html += '.input-with-camera { display: flex; gap: 8px; margin-bottom: 12px; }';
            html += '.main-input { flex: 1; padding: 14px; border: 2px solid #e5e7eb; border-radius: 8px; font-size: 16px; outline: none; }';
            html += '.main-input:focus { border-color: #3b82f6; }';
            html += '.camera-btn { padding: 14px 18px; background: #3b82f6; color: #fff; border: none; border-radius: 8px; font-size: 18px; cursor: pointer; }';
            html += '.feedback { padding: 8px 0; font-size: 14px; min-height: 24px; }';
            html += '.feedback.error { color: #ef4444; }';
            html += '.feedback.success { color: #22c55e; }';
            html += '.item-list-header { font-size: 13px; color: #64748b; margin: 16px 0 8px 0; }';
            html += '.item-list { display: flex; flex-direction: column; gap: 8px; max-height: 300px; overflow-y: auto; }';
            html += '.item-row { display: flex; justify-content: space-between; align-items: center; padding: 12px; background: #f8fafc; border-radius: 8px; cursor: pointer; border: 2px solid transparent; }';
            html += '.item-row:hover { border-color: #3b82f6; }';
            html += '.item-row.picked { opacity: 0.5; background: #dcfce7; }';
            html += '.item-row-main { display: flex; flex-direction: column; gap: 2px; }';
            html += '.item-row-name { font-weight: 600; color: #1e293b; font-size: 14px; }';
            html += '.item-row-line { font-size: 12px; color: #64748b; display: block; margin-top: 2px; }';
            html += '.item-row-qty { font-weight: 700; color: #3b82f6; font-size: 16px; }';
            html += '.item-row-tags { display: flex; gap: 6px; align-items: center; }';
            html += '.tag { padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 600; }';
            html += '.tag.serial { background: #8b5cf6; color: #fff; }';
            html += '.tag.picked { background: #22c55e; color: #fff; }';
            html += '.item-card { background: #f1f5f9; border-radius: 8px; padding: 12px; margin-bottom: 16px; }';
            html += '.item-card .item-name { font-weight: 700; color: #1e293b; font-size: 16px; }';
            html += '.item-card .item-desc { font-size: 13px; color: #64748b; margin-top: 4px; }';
            html += '.qty-info { display: flex; justify-content: space-around; margin-bottom: 16px; padding: 12px; background: #f8fafc; border-radius: 8px; }';
            html += '.qty-stat { text-align: center; }';
            html += '.qty-stat .label { display: block; font-size: 12px; color: #64748b; }';
            html += '.qty-stat .value { display: block; font-size: 24px; font-weight: 700; color: #1e293b; }';
            html += '.qty-stat.remaining .value { color: #3b82f6; }';
            html += '.qty-buttons { display: flex; gap: 8px; margin-bottom: 12px; }';
            html += '.qty-btn { flex: 1; padding: 12px; background: #f1f5f9; border: 2px solid #e5e7eb; border-radius: 8px; font-size: 18px; font-weight: 700; cursor: pointer; }';
            html += '.qty-btn:active { background: #e2e8f0; }';
            html += '.bin-section { margin-top: 16px; }';
            html += '.bin-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }';
            html += '.bin-header-title { font-weight: 600; color: #374151; }';
            html += '.show-all-toggle { display: flex; align-items: center; gap: 6px; font-size: 13px; color: #64748b; cursor: pointer; }';
            html += '.show-all-toggle input { width: 18px; height: 18px; }';
            html += '.recommended-bin { background: #dcfce7; border: 2px solid #22c55e; border-radius: 8px; padding: 16px; text-align: center; margin-bottom: 12px; cursor: pointer; }';
            html += '.recommended-bin .bin-label { font-size: 12px; color: #15803d; margin-bottom: 4px; }';
            html += '.recommended-bin .bin-name { font-size: 20px; font-weight: 700; color: #166534; }';
            html += '.recommended-bin .bin-qty { font-size: 13px; color: #15803d; }';
            html += '.bin-grid { display: none; flex-wrap: wrap; gap: 8px; }';
            html += '.bin-grid.show { display: flex; }';
            html += '.bin-btn { padding: 10px 16px; background: #f1f5f9; border: 2px solid #e5e7eb; border-radius: 8px; cursor: pointer; font-size: 14px; }';
            html += '.bin-btn:hover { border-color: #3b82f6; }';
            html += '.bin-btn.picked { opacity: 0.5; pointer-events: none; }';
            html += '.bin-btn .bin-btn-qty { font-size: 11px; color: #64748b; display: block; }';
            // Multi-bin picking styles
            html += '.picked-bins-section { margin-bottom: 16px; padding: 12px; background: #f0fdf4; border-radius: 8px; }';
            html += '.picked-bin-item { display: flex; justify-content: space-between; align-items: center; padding: 8px; background: #fff; border-radius: 6px; margin-bottom: 6px; }';
            html += '.picked-bin-item:last-child { margin-bottom: 0; }';
            html += '.picked-bin-name { font-weight: 600; color: #166534; }';
            html += '.picked-bin-qty { font-weight: 700; color: #3b82f6; }';
            html += '.picked-bin-remove { width: 24px; height: 24px; border-radius: 50%; border: none; background: #fee2e2; color: #ef4444; cursor: pointer; }';
            html += '.bin-qty-input-section { padding: 16px; background: #f1f5f9; border-radius: 12px; margin-bottom: 16px; }';
            html += '.bin-qty-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }';
            html += '.serial-section { margin-top: 16px; }';
            html += '.serial-list { display: flex; flex-direction: column; gap: 8px; max-height: 250px; overflow-y: auto; }';
            html += '.serial-item { display: flex; justify-content: space-between; align-items: center; padding: 12px; background: #f8fafc; border-radius: 8px; cursor: pointer; border: 2px solid transparent; }';
            html += '.serial-item:hover { border-color: #8b5cf6; }';
            html += '.serial-item.selected { background: #ede9fe; border-color: #8b5cf6; }';
            html += '.serial-item .serial-num { font-weight: 600; color: #1e293b; }';
            html += '.serial-item .serial-bin { font-size: 12px; color: #64748b; }';
            html += '.serial-item .check { color: #8b5cf6; font-size: 20px; display: none; }';
            html += '.serial-item.selected .check { display: block; }';
            html += '.selected-serials { margin-top: 12px; padding: 12px; background: #ede9fe; border-radius: 8px; }';
            html += '.selected-serials-title { font-size: 12px; color: #6d28d9; margin-bottom: 8px; }';
            html += '.selected-serial-tag { display: inline-block; padding: 4px 10px; background: #8b5cf6; color: #fff; border-radius: 4px; font-size: 12px; margin: 2px; }';
            html += '.carton-section { margin-top: 16px; }';
            html += '.carton-grid { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }';
            html += '.carton-btn { padding: 12px 16px; background: #f1f5f9; border: 2px solid #e5e7eb; border-radius: 8px; cursor: pointer; }';
            html += '.carton-btn:hover { border-color: #3b82f6; }';
            html += '.carton-btn.selected { background: #dbeafe; border-color: #3b82f6; }';
            html += '.action-buttons { display: flex; gap: 12px; margin-top: 20px; }';
            html += '.btn-back { flex: 1; padding: 14px; background: #f1f5f9; border: none; border-radius: 8px; font-size: 16px; cursor: pointer; }';
            html += '.btn-next { flex: 2; padding: 14px; background: #3b82f6; color: #fff; border: none; border-radius: 8px; font-size: 16px; font-weight: 600; cursor: pointer; }';
            html += '.btn-next:disabled { background: #94a3b8; cursor: not-allowed; }';
            html += '.btn-create-if { flex: 1; padding: 14px; background: #22c55e; color: #fff; border: none; border-radius: 8px; font-size: 16px; font-weight: 600; cursor: pointer; }';
            // Summary overlay
            html += '.summary-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); z-index: 200; display: none; }';
            html += '.summary-overlay.open { display: flex; align-items: flex-end; }';
            html += '.summary-panel { width: 100%; max-height: 90vh; background: #fff; border-radius: 16px 16px 0 0; overflow: hidden; display: flex; flex-direction: column; }';
            html += '.summary-header { display: flex; justify-content: space-between; align-items: center; padding: 16px; border-bottom: 1px solid #e5e7eb; }';
            html += '.summary-header span { font-weight: 700; font-size: 18px; }';
            html += '.close-btn { width: 32px; height: 32px; border-radius: 50%; background: #f1f5f9; border: none; font-size: 20px; cursor: pointer; }';
            html += '.summary-body { flex: 1; overflow-y: auto; padding: 16px; }';
            html += '.summary-item { display: flex; justify-content: space-between; padding: 12px; background: #f8fafc; border-radius: 8px; margin-bottom: 8px; }';
            html += '.summary-item-info { display: flex; flex-direction: column; }';
            html += '.summary-item-name { font-weight: 600; color: #1e293b; }';
            html += '.summary-item-details { font-size: 12px; color: #64748b; }';
            html += '.summary-item-qty { font-weight: 700; color: #3b82f6; font-size: 18px; }';
            html += '.remove-item-btn { width: 28px; height: 28px; border-radius: 50%; border: none; background: #fee2e2; color: #ef4444; font-size: 18px; cursor: pointer; display: flex; align-items: center; justify-content: center; }';
            html += '.remove-item-btn:hover { background: #ef4444; color: #fff; }';
            html += '.edit-carton-btn { width: 28px; height: 28px; border-radius: 50%; border: none; background: #dbeafe; color: #3b82f6; font-size: 14px; cursor: pointer; display: flex; align-items: center; justify-content: center; }';
            html += '.edit-carton-btn:hover { background: #3b82f6; color: #fff; }';
            // Change carton modal styles
            html += '.change-carton-modal { position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: none; align-items: center; justify-content: center; z-index: 400; }';
            html += '.change-carton-modal.open { display: flex; }';
            html += '.change-carton-panel { background: #fff; border-radius: 16px; max-width: 400px; width: 90%; max-height: 80vh; overflow: hidden; display: flex; flex-direction: column; }';
            html += '.change-carton-header { padding: 16px; border-bottom: 1px solid #e5e7eb; display: flex; justify-content: space-between; align-items: center; }';
            html += '.change-carton-header span { font-weight: 700; font-size: 18px; color: #1e293b; }';
            html += '.change-carton-body { padding: 16px; overflow-y: auto; }';
            html += '.change-carton-info { margin-bottom: 16px; padding: 12px; background: #f8fafc; border-radius: 8px; }';
            html += '.change-carton-info .label { font-size: 12px; color: #64748b; }';
            html += '.change-carton-info .value { font-weight: 600; color: #1e293b; }';
            html += '.summary-carton { margin-top: 16px; padding: 12px; background: #fef3c7; border-radius: 8px; }';
            html += '.summary-carton-title { font-size: 12px; color: #92400e; margin-bottom: 4px; }';
            html += '.summary-carton-name { font-weight: 700; color: #78350f; }';
            html += '.summary-footer { padding: 16px; border-top: 1px solid #e5e7eb; display: flex; flex-direction: column; gap: 12px; }';
            html += '.staging-section { padding: 12px; background: #f0fdf4; border-radius: 8px; margin-bottom: 12px; }';
            html += '.staging-title { font-size: 12px; color: #15803d; margin-bottom: 8px; }';
            html += '.staging-bins { display: flex; flex-wrap: wrap; gap: 6px; }';
            html += '.staging-bin-btn { padding: 8px 12px; background: #dcfce7; border: 2px solid #86efac; border-radius: 6px; cursor: pointer; font-size: 13px; }';
            html += '.staging-bin-btn.selected { background: #22c55e; color: #fff; border-color: #22c55e; }';
            html += '.summary-actions { display: flex; gap: 12px; }';
            html += '.btn-add-more { flex: 1; padding: 14px; background: #f1f5f9; border: none; border-radius: 8px; font-size: 14px; cursor: pointer; }';
            html += '.btn-submit-if { flex: 2; padding: 14px; background: #22c55e; color: #fff; border: none; border-radius: 8px; font-size: 16px; font-weight: 600; cursor: pointer; }';
            html += '.btn-submit-if:disabled { background: #94a3b8; cursor: not-allowed; }';
            // Toast
            html += '.success-toast { position: fixed; bottom: 80px; left: 50%; transform: translateX(-50%); background: #22c55e; color: #fff; padding: 12px 24px; border-radius: 8px; display: none; z-index: 300; }';
            html += '.success-toast.show { display: flex; align-items: center; gap: 8px; }';
            html += '</style>';

            // ==================== TOP BAR ====================
            html += '<div class="top-bar">';
            html += '<div class="order-info">';
            html += '<span class="order-num">' + soNumber + '</span>';
            html += '<span class="order-customer">' + customerName + '</span>';
            html += '</div>';
            html += '<button type="button" class="btn-summary" onclick="showSummary()">';
            html += '<span class="badge" id="pickedCount">0</span> View Summary';
            html += '</button>';
            html += '</div>';

            // ==================== STEP 1: SCAN ITEM ====================
            html += '<div class="scan-page active" id="page_item">';
            html += '<div class="scan-header">SCAN ITEM</div>';
            html += '<div class="scan-body">';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="itemInput" class="main-input" placeholder="Scan item barcode..." autofocus autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openItemScanner()">📷</button>';
            html += '</div>';
            html += '<div class="feedback" id="itemFeedback"></div>';
            html += '<div class="item-list-header">Or select from list:</div>';
            html += '<div class="item-list" id="itemList">';
            for (var j = 0; j < tasks.length; j++) {
                var t = tasks[j];
                var remaining = t.pickQty - t.pickedQty;
                // Hide fully picked items initially (status 3 = completed)
                var hiddenStyle = t.status === '3' ? ' style="display:none;"' : '';
                var pickedClass = t.status === '3' ? ' picked' : '';
                var typeTag = t.isSerialized ? '<span class="tag serial">Serial</span>' : '';
                if (t.status === '3') typeTag += '<span class="tag picked">Done</span>';
                // SO Line info
                var lineInfo = t.lineNum ? 'Line ' + t.lineNum : '';
                html += '<div class="item-row' + pickedClass + '" data-idx="' + j + '" data-task-id="' + t.taskId + '"' + hiddenStyle + ' onclick="selectItemFromList(' + j + ')">';
                html += '<div class="item-row-main">';
                html += '<span class="item-row-name">' + t.itemName + '</span>';
                html += '<span class="item-row-line">' + lineInfo + (t.isSerialized ? ' • Serialized' : '') + '</span>';
                html += '</div>';
                html += '<div style="display:flex;align-items:center;gap:12px;">';
                html += '<div class="item-row-tags">' + typeTag + '</div>';
                html += '<span class="item-row-qty" id="itemRowQty_' + j + '">' + remaining + '</span>';
                html += '</div>';
                html += '</div>';
            }
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== STEP 2: ENTER QUANTITY ====================
            html += '<div class="scan-page" id="page_qty">';
            html += '<div class="scan-header">SCAN / ENTER QUANTITY</div>';
            html += '<div class="scan-body">';
            html += '<div class="item-card" id="qtyItemCard"></div>';
            html += '<div class="qty-info">';
            html += '<div class="qty-stat"><span class="label">Required</span><span class="value" id="qtyRequired">0</span></div>';
            html += '<div class="qty-stat remaining"><span class="label">Remaining</span><span class="value" id="qtyRemaining">0</span></div>';
            html += '</div>';
            // Scannable quantity input
            html += '<div class="input-with-camera" style="margin-bottom:12px;">';
            html += '<input type="text" id="qtyScanInput" class="main-input" placeholder="Scan quantity barcode..." autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openQtyScanner()">📷</button>';
            html += '</div>';
            html += '<div class="qty-buttons">';
            html += '<button type="button" class="qty-btn" onclick="adjustQty(-1)">−</button>';
            html += '<input type="number" id="qtyInput" class="main-input" style="text-align:center;font-size:24px;font-weight:700;" min="1" value="1">';
            html += '<button type="button" class="qty-btn" onclick="adjustQty(1)">+</button>';
            html += '</div>';
            html += '<div class="feedback" id="qtyFeedback"></div>';
            html += '<div class="action-buttons">';
            html += '<button type="button" class="btn-back" onclick="showPage(\'item\')">← Back</button>';
            html += '<button type="button" class="btn-next" onclick="proceedFromQty()">Next →</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== STEP 3A: SELECT BIN (non-serialized) ====================
            html += '<div class="scan-page" id="page_bin">';
            html += '<div class="scan-header">SELECT BIN</div>';
            html += '<div class="scan-body">';
            html += '<div class="item-card" id="binItemCard"></div>';
            // Show remaining qty to pick
            html += '<div class="qty-info" style="margin-bottom:12px;">';
            html += '<div class="qty-stat"><span class="label">Total to pick</span><span class="value" id="binTotalQty">0</span></div>';
            html += '<div class="qty-stat remaining"><span class="label">Remaining</span><span class="value" id="binRemainingQty">0</span></div>';
            html += '</div>';
            // Already picked bins list
            html += '<div class="picked-bins-section" id="pickedBinsSection" style="display:none;">';
            html += '<div class="item-list-header">Picked from bins:</div>';
            html += '<div id="pickedBinsList"></div>';
            html += '</div>';
            // Bin qty input (shown after selecting bin)
            html += '<div class="bin-qty-input-section" id="binQtySection" style="display:none;">';
            html += '<div class="bin-qty-header">';
            html += '<span id="selectedBinName" style="font-weight:600;"></span>';
            html += '<span style="color:#64748b;">Available: <span id="selectedBinAvailable">0</span></span>';
            html += '</div>';
            html += '<div class="qty-buttons" style="margin:12px 0;">';
            html += '<button type="button" class="qty-btn" onclick="adjustBinQty(-1)">−</button>';
            html += '<input type="number" id="binQtyInput" class="main-input" style="text-align:center;font-size:24px;font-weight:700;width:100px;" min="1" value="1">';
            html += '<button type="button" class="qty-btn" onclick="adjustBinQty(1)">+</button>';
            html += '</div>';
            html += '<button type="button" class="btn-next" style="width:100%;margin-bottom:12px;" onclick="confirmBinPick()">Add from this bin</button>';
            html += '<button type="button" style="background:none;border:none;color:#64748b;cursor:pointer;" onclick="cancelBinSelection()">Cancel</button>';
            html += '</div>';
            // Bin selection section
            html += '<div class="bin-selection-section" id="binSelectionSection">';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="binInput" class="main-input" placeholder="Scan bin barcode..." autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openBinScanner()">📷</button>';
            html += '</div>';
            html += '<div class="feedback" id="binFeedback"></div>';
            html += '<div class="bin-section">';
            html += '<div class="bin-header">';
            html += '<span class="bin-header-title">Pick from bin:</span>';
            html += '<label class="show-all-toggle"><input type="checkbox" id="showAllBins" onchange="toggleAllBins()"> Show all inventory</label>';
            html += '</div>';
            html += '<div class="recommended-bin" id="recommendedBin" onclick="selectRecommendedBin()"></div>';
            html += '<div class="bin-grid" id="binGrid"></div>';
            html += '</div>';
            html += '</div>';
            html += '<div class="action-buttons">';
            html += '<button type="button" class="btn-back" onclick="goBackFromBin()">← Back</button>';
            html += '<button type="button" class="btn-next" id="binNextBtn" disabled onclick="proceedFromBin()">Next →</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== STEP 3B: SELECT SERIAL (serialized items) ====================
            html += '<div class="scan-page" id="page_serial">';
            html += '<div class="scan-header">SELECT SERIAL NUMBERS</div>';
            html += '<div class="scan-body">';
            html += '<div class="item-card" id="serialItemCard"></div>';
            html += '<div class="qty-info">';
            html += '<div class="qty-stat"><span class="label">Need to select</span><span class="value" id="serialQtyNeeded">0</span></div>';
            html += '<div class="qty-stat remaining"><span class="label">Selected</span><span class="value" id="serialQtySelected">0</span></div>';
            html += '</div>';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="serialInput" class="main-input" placeholder="Scan serial number..." autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openSerialScanner()">📷</button>';
            html += '</div>';
            html += '<div class="feedback" id="serialFeedback"></div>';
            html += '<div class="serial-section">';
            html += '<div class="item-list-header">Available serial numbers:</div>';
            html += '<div class="serial-list" id="serialList"></div>';
            html += '</div>';
            html += '<div class="selected-serials" id="selectedSerialsSection" style="display:none;">';
            html += '<div class="selected-serials-title">Selected:</div>';
            html += '<div id="selectedSerialTags"></div>';
            html += '</div>';
            html += '<div class="action-buttons">';
            html += '<button type="button" class="btn-back" onclick="showPage(\'qty\')">← Back</button>';
            html += '<button type="button" class="btn-next" id="serialNextBtn" disabled onclick="proceedFromSerial()">Next →</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== STEP 4: SELECT CARTON ====================
            html += '<div class="scan-page" id="page_carton">';
            html += '<div class="scan-header">SELECT CARTON / PALLET</div>';
            html += '<div class="scan-body">';
            html += '<div class="item-card" id="cartonItemCard"></div>';
            html += '<div class="input-with-camera">';
            html += '<input type="text" id="cartonInput" class="main-input" placeholder="Scan or type carton/pallet name..." autocomplete="off">';
            html += '<button type="button" class="camera-btn" onclick="openCartonScanner()">📷</button>';
            html += '<button type="button" style="padding:14px 18px;background:#22c55e;color:#fff;border:none;border-radius:8px;font-size:16px;cursor:pointer;" onclick="createNewCarton()">+</button>';
            html += '</div>';
            html += '<div class="feedback" id="cartonFeedback"></div>';
            html += '<div class="carton-section">';
            html += '<div class="item-list-header">Select carton/pallet (auto-adds item):</div>';
            html += '<div class="carton-grid" id="cartonGrid"></div>';
            html += '</div>';
            html += '<div class="action-buttons">';
            html += '<button type="button" class="btn-back" onclick="goBackFromCarton()">← Back</button>';
            html += '</div>';
            html += '<div style="margin-top:12px;text-align:center;font-size:13px;color:#64748b;">Selecting carton will add item and go to next</div>';
            html += '</div>';
            html += '</div>';

            // ==================== SUMMARY OVERLAY ====================
            html += '<div class="summary-overlay" id="summaryOverlay">';
            html += '<div class="summary-panel">';
            html += '<div class="summary-header">';
            html += '<span>Pick Summary</span>';
            html += '<button type="button" class="close-btn" onclick="hideSummary()">×</button>';
            html += '</div>';
            html += '<div class="summary-body" id="summaryBody">';
            html += '<div style="text-align:center;color:#64748b;padding:40px;">No items picked yet</div>';
            html += '</div>';
            html += '<div class="summary-footer">';
            // Only show staging bin section if useObBin is enabled
            if (useObBin) {
                html += '<div class="staging-section">';
                html += '<div class="staging-title">Scan Staging Bin for Fulfillment:</div>';
                // Scannable input for staging bin
                html += '<div class="input-with-camera" style="margin-bottom:10px;">';
                html += '<input type="text" id="stagingBinInput" class="main-input" placeholder="Scan staging bin..." autocomplete="off">';
                html += '<button type="button" class="camera-btn" onclick="openStagingBinScanner()">📷</button>';
                html += '</div>';
                html += '<div class="feedback" id="stagingBinFeedback"></div>';
                html += '<div class="staging-bins" id="stagingBins">';
                for (var sb = 0; sb < stagingBins.length; sb++) {
                    html += '<button type="button" class="staging-bin-btn" onclick="selectStagingBin(\'' + stagingBins[sb].id + '\', \'' + stagingBins[sb].name + '\')">' + stagingBins[sb].name + '</button>';
                }
                if (stagingBins.length === 0) {
                    html += '<div style="color:#ef4444;font-size:13px;">No staging bins found</div>';
                }
                html += '</div>';
                html += '</div>';
            }
            html += '<div class="summary-actions">';
            html += '<button type="button" class="btn-add-more" onclick="hideSummary()">+ Add More Items</button>';
            html += '<button type="button" class="btn-submit-if" id="submitIfBtn" disabled onclick="submitItemFulfillment()">Create IF</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // ==================== CHANGE CARTON MODAL (only if carton mode enabled) ====================
            if (usePickCarton) {
                html += '<div class="change-carton-modal" id="changeCartonModal">';
                html += '<div class="change-carton-panel">';
                html += '<div class="change-carton-header">';
                html += '<span>Change Carton</span>';
                html += '<button type="button" class="close-btn" onclick="hideChangeCartonModal()">×</button>';
                html += '</div>';
                html += '<div class="change-carton-body">';
                html += '<div class="change-carton-info">';
                html += '<div class="label">Item</div>';
                html += '<div class="value" id="changeCartonItemName"></div>';
                html += '</div>';
                html += '<div class="change-carton-info">';
                html += '<div class="label">Current Carton</div>';
                html += '<div class="value" id="changeCartonCurrent"></div>';
                html += '</div>';
                html += '<div class="item-list-header">Select new carton:</div>';
                html += '<div class="carton-grid" id="changeCartonGrid"></div>';
                html += '</div>';
                html += '</div>';
                html += '</div>';
            }

            // ==================== SUCCESS TOAST ====================
            html += '<div class="success-toast" id="successToast">✓ <span id="toastText">Item added!</span></div>';

            // ==================== CAMERA SCANNER MODAL ====================
            html += getCameraScannerModal();

            // ==================== JAVASCRIPT ====================
            html += '<script>';
            html += 'var batchId = "' + batchId + '";';
            html += 'var soId = "' + soId + '";';
            html += 'var locationId = "' + locationId + '";';
            html += 'var locationName = "' + encodeURIComponent(locationName) + '";';
            html += 'var tasks = ' + JSON.stringify(tasks) + ';';
            html += 'var stagingBins = ' + JSON.stringify(stagingBins) + ';';
            html += 'var locationHasBins = ' + locationHasBins + ';';
            html += 'var usePickCarton = ' + usePickCarton + ';';
            html += 'var useObBin = ' + useObBin + ';';

            // State management
            html += 'var state = {';
            html += '  currentTask: null,';
            html += '  currentQty: 1,';
            html += '  currentBin: null,';
            html += '  currentSerials: [],';
            html += '  currentCarton: null,';
            html += '  pickedItems: [],';
            html += '  selectedStagingBin: null,';
            html += '  availableBins: [],';
            html += '  availableSerials: [],';
            html += '  cartons: [],';
            html += '  lastUsedCarton: null,';
            html += '  pickedBins: [],'; // Multiple bins with qty for current pick
            html += '  remainingQtyToPick: 0'; // Remaining qty to pick from bins
            html += '};';

            // Load picked items from cache on page load
            html += 'function loadPickedItemsFromCache() {';
            html += '  fetch("' + getSuiteletUrl('get_picked_items') + '&so_id=" + soId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(items) {';
            html += '      if (items && items.length > 0) {';
            html += '        state.pickedItems = items;';
            html += '        updatePickedCountUI();';
            html += '        updateItemListUI();';
            html += '      }';
            html += '    })';
            html += '    .catch(function(e) { console.error("Load picked items error:", e); });';
            html += '}';

            // Save picked items to cache
            html += 'function savePickedItemsToCache() {';
            html += '  fetch("' + getSuiteletUrl('save_picked_items') + '&so_id=" + soId + "&picked_items=" + encodeURIComponent(JSON.stringify(state.pickedItems)), { method: "POST" })';
            html += '    .catch(function(e) { console.error("Save picked items error:", e); });';
            html += '}';

            // Initialize - load picked items and cartons
            html += 'document.addEventListener("DOMContentLoaded", function() {';
            html += '  loadPickedItemsFromCache();';
            html += '});';

            // Universal scanner script
            html += getUniversalScannerScript();

            // Page navigation
            html += 'function showPage(page) {';
            html += '  document.querySelectorAll(".scan-page").forEach(function(p) { p.classList.remove("active"); });';
            html += '  document.getElementById("page_" + page).classList.add("active");';
            html += '  document.querySelectorAll(".feedback").forEach(function(f) { f.textContent = ""; f.className = "feedback"; });';
            html += '  var input = document.querySelector("#page_" + page + " .main-input");';
            html += '  if (input) { setTimeout(function() { input.focus(); input.value = ""; }, 50); }';
            html += '}';

            // ==================== SCANNER AUTO-DETECTION ====================
            html += 'var scannerTimers = {};';
            html += 'function setupScannerDetection(inputId, callback) {';
            html += '  var inp = document.getElementById(inputId);';
            html += '  if (!inp) return;';
            html += '  var lastInputTime = 0;';
            html += '  var inputBuffer = "";';
            html += '  inp.addEventListener("input", function(e) {';
            html += '    var now = Date.now();';
            html += '    var timeDiff = now - lastInputTime;';
            html += '    lastInputTime = now;';
            html += '    if (timeDiff > 100) inputBuffer = "";';
            html += '    inputBuffer += e.data || "";';
            html += '    if (scannerTimers[inputId]) clearTimeout(scannerTimers[inputId]);';
            html += '    if (timeDiff < 50 && inputBuffer.length >= 3) {';
            html += '      scannerTimers[inputId] = setTimeout(function() {';
            html += '        var currentVal = inp.value.trim();';
            html += '        if (currentVal && currentVal.length >= 3) {';
            html += '          callback(currentVal);';
            html += '          inp.value = "";';
            html += '          inputBuffer = "";';
            html += '        }';
            html += '      }, 100);';
            html += '    }';
            html += '  });';
            html += '}';

            // ==================== ITEM SCANNING ====================
            html += 'function openItemScanner() { openLiveScanner("item", handleItemScan); }';

            html += 'document.getElementById("itemInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); handleItemScan(this.value); this.value = ""; }';
            html += '});';

            // Auto-detect barcode scanner input for item
            html += 'setupScannerDetection("itemInput", handleItemScan);';

            html += 'function handleItemScan(val) {';
            html += '  if (!val) return;';
            html += '  var fb = document.getElementById("itemFeedback");';
            html += '  var searchVal = val.toUpperCase().trim();';
            html += '  var found = null;';
            html += '  for (var i = 0; i < tasks.length; i++) {';
            html += '    if (tasks[i].itemName.toUpperCase().indexOf(searchVal) !== -1) { found = tasks[i]; found.index = i; break; }';
            html += '  }';
            html += '  if (!found) { fb.className = "feedback error"; fb.textContent = "Item not found: " + val; return; }';
            html += '  var remaining = found.pickQty - found.pickedQty - getPickedQtyForTask(found.taskId);';
            html += '  if (remaining <= 0) { fb.className = "feedback error"; fb.textContent = "Item already fully picked"; return; }';
            html += '  state.currentTask = found;';
            html += '  state.currentTask.remaining = remaining;';
            html += '  state.currentQty = remaining;';
            html += '  state.currentBin = null;';
            html += '  state.currentSerials = [];';
            html += '  fb.className = "feedback success"; fb.textContent = "Found: " + found.itemName;';
            html += '  setupQtyPage();';
            // Auto-advance to qty page
            html += '  setTimeout(function() { showPage("qty"); }, 300);';
            html += '}';

            html += 'function selectItemFromList(idx) {';
            html += '  var task = tasks[idx];';
            html += '  if (!task || task.status === "3") return;';
            html += '  var remaining = task.pickQty - task.pickedQty - getPickedQtyForTask(task.taskId);';
            html += '  if (remaining <= 0) { document.getElementById("itemFeedback").textContent = "Already picked"; return; }';
            html += '  state.currentTask = task;';
            html += '  state.currentTask.index = idx;';
            html += '  state.currentTask.remaining = remaining;';
            html += '  state.currentQty = remaining;';
            html += '  state.currentBin = null;';
            html += '  state.currentSerials = [];';
            html += '  setupQtyPage();';
            html += '  showPage("qty");';
            html += '}';

            html += 'function getPickedQtyForTask(taskId) {';
            html += '  var total = 0;';
            html += '  state.pickedItems.forEach(function(item) { if (item.taskId == taskId) total += item.qty; });';
            html += '  return total;';
            html += '}';

            // ==================== QUANTITY PAGE ====================
            html += 'function setupQtyPage() {';
            html += '  var task = state.currentTask;';
            html += '  var card = "<div class=\\"item-name\\">" + task.itemName + "</div>";';
            html += '  if (task.itemDescription) card += "<div class=\\"item-desc\\">" + task.itemDescription + "</div>";';
            html += '  if (task.isSerialized) card += "<span class=\\"tag serial\\">Serialized</span>";';
            html += '  if (!task.useBins || !locationHasBins) card += "<span class=\\"tag\\" style=\\"background:#64748b;color:#fff;\\">No Bin</span>";';
            html += '  document.getElementById("qtyItemCard").innerHTML = card;';
            html += '  document.getElementById("qtyRequired").textContent = task.pickQty;';
            html += '  document.getElementById("qtyRemaining").textContent = task.remaining;';
            html += '  document.getElementById("qtyInput").value = task.remaining;';
            html += '  document.getElementById("qtyInput").max = task.remaining;';
            html += '  state.currentQty = task.remaining;';
            html += '}';

            html += 'function adjustQty(delta) {';
            html += '  var input = document.getElementById("qtyInput");';
            html += '  var val = parseInt(input.value) + delta;';
            html += '  var max = parseInt(input.max);';
            html += '  if (val >= 1 && val <= max) { input.value = val; state.currentQty = val; }';
            html += '}';

            html += 'document.getElementById("qtyInput").addEventListener("change", function() {';
            html += '  var val = parseInt(this.value);';
            html += '  var max = parseInt(this.max);';
            html += '  if (val < 1) val = 1;';
            html += '  if (val > max) val = max;';
            html += '  this.value = val;';
            html += '  state.currentQty = val;';
            html += '});';

            // Quantity number input - Enter to proceed
            html += 'document.getElementById("qtyInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); handleQtyScan(this.value); }';
            html += '});';

            // Quantity scan input - for barcode scanner
            html += 'function openQtyScanner() { openLiveScanner("qty", handleQtyScan); }';

            html += 'document.getElementById("qtyScanInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); handleQtyScan(this.value); this.value = ""; }';
            html += '});';

            html += 'setupScannerDetection("qtyScanInput", handleQtyScan);';

            html += 'function handleQtyScan(val) {';
            html += '  var fb = document.getElementById("qtyFeedback");';
            html += '  var qty = parseInt(val);';
            html += '  if (isNaN(qty) || qty < 1) { fb.className = "feedback error"; fb.textContent = "Enter valid quantity"; return; }';
            html += '  if (qty > state.currentTask.remaining) { fb.className = "feedback error"; fb.textContent = "Max allowed: " + state.currentTask.remaining; return; }';
            html += '  state.currentQty = qty;';
            html += '  document.getElementById("qtyInput").value = qty;';
            html += '  fb.className = "feedback success"; fb.textContent = "Qty: " + qty;';
            // Auto-advance after qty scan
            html += '  setTimeout(function() { proceedFromQty(); }, 300);';
            html += '}';

            html += 'function proceedFromQty() {';
            html += '  var fb = document.getElementById("qtyFeedback");';
            html += '  var qty = parseInt(document.getElementById("qtyInput").value);';
            html += '  if (isNaN(qty) || qty < 1) { fb.className = "feedback error"; fb.textContent = "Enter valid quantity"; return; }';
            html += '  if (qty > state.currentTask.remaining) { fb.className = "feedback error"; fb.textContent = "Max allowed: " + state.currentTask.remaining; return; }';
            html += '  state.currentQty = qty;';
            // Check item type: serialized -> serial page, uses bins -> bin page, otherwise -> carton page
            html += '  if (state.currentTask.isSerialized) {';
            html += '    setupSerialPage();';
            html += '    showPage("serial");';
            html += '  } else if (state.currentTask.useBins && locationHasBins) {';
            html += '    setupBinPage();';
            html += '    showPage("bin");';
            html += '  } else {';
            // Skip bin page - go directly to carton
            html += '    state.currentBin = null;';
            html += '    setupCartonPage();';
            html += '    showPage("carton");';
            html += '  }';
            html += '}';

            // ==================== BIN PAGE ====================
            html += 'function setupBinPage() {';
            html += '  var task = state.currentTask;';
            html += '  document.getElementById("binItemCard").innerHTML = "<div class=\\"item-name\\">" + task.itemName + "</div><div class=\\"item-desc\\">Select bin(s) for picking</div>";';
            html += '  document.getElementById("binNextBtn").disabled = true;';
            html += '  state.currentBin = null;';
            html += '  state.pickedBins = [];';
            html += '  state.remainingQtyToPick = state.currentQty;';
            // Update qty display
            html += '  document.getElementById("binTotalQty").textContent = state.currentQty;';
            html += '  document.getElementById("binRemainingQty").textContent = state.remainingQtyToPick;';
            // Reset UI
            html += '  document.getElementById("showAllBins").checked = false;';
            html += '  document.getElementById("binGrid").classList.remove("show");';
            html += '  document.getElementById("binQtySection").style.display = "none";';
            html += '  document.getElementById("binSelectionSection").style.display = "block";';
            html += '  document.getElementById("pickedBinsSection").style.display = "none";';
            html += '  document.getElementById("binFeedback").textContent = "";';
            html += '  loadBinsForItem(task.itemId);';
            html += '}';

            html += 'function loadBinsForItem(itemId) {';
            html += '  document.getElementById("recommendedBin").innerHTML = "<div class=\\"bin-label\\">Loading...</div>";';
            html += '  fetch("' + getSuiteletUrl('get_bins_for_item') + '&item_id=" + itemId + "&location_id=" + locationId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(bins) {';
            html += '      state.availableBins = bins;';
            html += '      renderBinGrid();';
            html += '    })';
            html += '    .catch(function(e) {';
            html += '      console.error("Load bins error:", e);';
            html += '      document.getElementById("recommendedBin").innerHTML = "<div class=\\"bin-label\\">Error loading bins</div>";';
            html += '    });';
            html += '}';

            html += 'function renderBinGrid() {';
            html += '  var bins = state.availableBins;';
            // Subtract already picked quantities from available
            html += '  var adjustedBins = bins.map(function(bin) {';
            html += '    var picked = state.pickedBins.find(function(p) { return p.id == bin.id; });';
            html += '    return { id: bin.id, name: bin.name, qty: bin.qty - (picked ? picked.qty : 0), originalQty: bin.qty };';
            html += '  }).filter(function(b) { return b.qty > 0; });';
            html += '  if (adjustedBins.length > 0) {';
            html += '    var rec = adjustedBins[0];';
            html += '    document.getElementById("recommendedBin").innerHTML = "<div class=\\"bin-label\\">Recommended Bin</div><div class=\\"bin-name\\">" + rec.name + "</div><div class=\\"bin-qty\\">Available: " + rec.qty + "</div>";';
            html += '    document.getElementById("recommendedBin").setAttribute("data-bin-id", rec.id);';
            html += '    document.getElementById("recommendedBin").setAttribute("data-bin-name", rec.name);';
            html += '    document.getElementById("recommendedBin").setAttribute("data-bin-qty", rec.qty);';
            html += '  } else {';
            html += '    document.getElementById("recommendedBin").innerHTML = "<div class=\\"bin-label\\">No more inventory available</div>";';
            html += '    document.getElementById("recommendedBin").removeAttribute("data-bin-id");';
            html += '  }';
            html += '  var gridHtml = "";';
            html += '  adjustedBins.forEach(function(bin) {';
            html += '    gridHtml += "<button type=\\"button\\" class=\\"bin-btn\\" data-bin-id=\\"" + bin.id + "\\" onclick=\\"selectBinForQty(\\\'" + bin.id + "\\\', \\\'" + bin.name + "\\\', " + bin.qty + ")\\"><span>" + bin.name + "</span><span class=\\"bin-btn-qty\\">Qty: " + bin.qty + "</span></button>";';
            html += '  });';
            html += '  document.getElementById("binGrid").innerHTML = gridHtml || "<div style=\\"color:#64748b;\\">No bins available</div>";';
            html += '}';

            html += 'function toggleAllBins() {';
            html += '  var show = document.getElementById("showAllBins").checked;';
            html += '  document.getElementById("binGrid").classList.toggle("show", show);';
            html += '}';

            html += 'function selectRecommendedBin() {';
            html += '  var el = document.getElementById("recommendedBin");';
            html += '  var binId = el.getAttribute("data-bin-id");';
            html += '  var binName = el.getAttribute("data-bin-name");';
            html += '  var binQty = parseInt(el.getAttribute("data-bin-qty")) || 0;';
            html += '  if (binId) selectBinForQty(binId, binName, binQty);';
            html += '}';

            // Select bin and show qty input
            html += 'function selectBinForQty(binId, binName, availableQty) {';
            html += '  state.currentBin = { id: binId, name: binName, availableQty: availableQty };';
            // Default qty: min of remaining needed or available
            html += '  var defaultQty = Math.min(state.remainingQtyToPick, availableQty);';
            html += '  document.getElementById("selectedBinName").textContent = binName;';
            html += '  document.getElementById("selectedBinAvailable").textContent = availableQty;';
            html += '  document.getElementById("binQtyInput").value = defaultQty;';
            html += '  document.getElementById("binQtyInput").max = Math.min(state.remainingQtyToPick, availableQty);';
            // Show qty input, hide selection section
            html += '  document.getElementById("binQtySection").style.display = "block";';
            html += '  document.getElementById("binSelectionSection").style.display = "none";';
            html += '  document.getElementById("binQtyInput").focus();';
            html += '  document.getElementById("binQtyInput").select();';
            html += '}';

            html += 'function adjustBinQty(delta) {';
            html += '  var inp = document.getElementById("binQtyInput");';
            html += '  var val = parseInt(inp.value) || 0;';
            html += '  var max = Math.min(state.remainingQtyToPick, state.currentBin.availableQty);';
            html += '  val = Math.max(1, Math.min(max, val + delta));';
            html += '  inp.value = val;';
            html += '}';

            // Enter key on bin qty input - confirm and proceed
            html += 'if (document.getElementById("binQtyInput")) {';
            html += '  document.getElementById("binQtyInput").addEventListener("keypress", function(e) {';
            html += '    if (e.key === "Enter") { e.preventDefault(); confirmBinPick(); }';
            html += '  });';
            html += '}';

            html += 'function cancelBinSelection() {';
            html += '  state.currentBin = null;';
            html += '  document.getElementById("binQtySection").style.display = "none";';
            html += '  document.getElementById("binSelectionSection").style.display = "block";';
            html += '}';

            html += 'function confirmBinPick() {';
            html += '  var qty = parseInt(document.getElementById("binQtyInput").value) || 0;';
            html += '  var max = Math.min(state.remainingQtyToPick, state.currentBin.availableQty);';
            html += '  if (qty < 1 || qty > max) {';
            html += '    alert("Invalid quantity. Must be between 1 and " + max);';
            html += '    return;';
            html += '  }';
            // Add to picked bins
            html += '  state.pickedBins.push({ id: state.currentBin.id, name: state.currentBin.name, qty: qty });';
            html += '  state.remainingQtyToPick -= qty;';
            // Update display
            html += '  document.getElementById("binRemainingQty").textContent = state.remainingQtyToPick;';
            html += '  updatePickedBinsDisplay();';
            html += '  document.getElementById("binQtySection").style.display = "none";';
            html += '  state.currentBin = null;';
            // If all qty picked, AUTO-ADVANCE to pallet/carton page
            html += '  if (state.remainingQtyToPick <= 0) {';
            html += '    document.getElementById("binFeedback").className = "feedback success";';
            html += '    document.getElementById("binFeedback").textContent = "All quantity picked! Moving to pallet...";';
            html += '    setTimeout(function() { proceedFromBin(); }, 500);';
            html += '  } else {';
            // Go back to bin selection for remaining
            html += '    renderBinGrid();';
            html += '    document.getElementById("binSelectionSection").style.display = "block";';
            html += '    document.getElementById("binFeedback").className = "feedback";';
            html += '    document.getElementById("binFeedback").textContent = "Pick " + state.remainingQtyToPick + " more from another bin";';
            html += '  }';
            html += '}';

            html += 'function updatePickedBinsDisplay() {';
            html += '  var section = document.getElementById("pickedBinsSection");';
            html += '  var list = document.getElementById("pickedBinsList");';
            html += '  if (state.pickedBins.length === 0) {';
            html += '    section.style.display = "none";';
            html += '    return;';
            html += '  }';
            html += '  section.style.display = "block";';
            html += '  var html = "";';
            html += '  state.pickedBins.forEach(function(bin, idx) {';
            html += '    html += "<div class=\\"picked-bin-item\\"><span class=\\"picked-bin-name\\">" + bin.name + "</span><span class=\\"picked-bin-qty\\">" + bin.qty + "</span><button type=\\"button\\" class=\\"picked-bin-remove\\" onclick=\\"removePickedBin(" + idx + ")\\">×</button></div>";';
            html += '  });';
            html += '  list.innerHTML = html;';
            html += '}';

            html += 'function removePickedBin(idx) {';
            html += '  var removed = state.pickedBins.splice(idx, 1)[0];';
            html += '  state.remainingQtyToPick += removed.qty;';
            html += '  document.getElementById("binRemainingQty").textContent = state.remainingQtyToPick;';
            html += '  document.getElementById("binNextBtn").disabled = true;';
            html += '  updatePickedBinsDisplay();';
            html += '  renderBinGrid();';
            html += '  document.getElementById("binSelectionSection").style.display = "block";';
            html += '  document.getElementById("binFeedback").className = "feedback";';
            html += '  document.getElementById("binFeedback").textContent = "";';
            html += '}';

            html += 'function goBackFromBin() {';
            html += '  state.pickedBins = [];';
            html += '  showPage("qty");';
            html += '}';

            html += 'function openBinScanner() { openLiveScanner("bin", handleBinScan); }';

            html += 'document.getElementById("binInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); handleBinScan(this.value); this.value = ""; }';
            html += '});';

            // Auto-detect barcode scanner for bin
            html += 'setupScannerDetection("binInput", handleBinScan);';

            html += 'function handleBinScan(val) {';
            html += '  if (!val) return;';
            html += '  var fb = document.getElementById("binFeedback");';
            // Find bin, accounting for already picked
            html += '  var bins = state.availableBins;';
            html += '  var found = null;';
            html += '  for (var i = 0; i < bins.length; i++) {';
            html += '    if (bins[i].name.toUpperCase() === val.toUpperCase()) {';
            html += '      var picked = state.pickedBins.find(function(p) { return p.id == bins[i].id; });';
            html += '      var available = bins[i].qty - (picked ? picked.qty : 0);';
            html += '      if (available > 0) {';
            html += '        found = { id: bins[i].id, name: bins[i].name, qty: available };';
            html += '        break;';
            html += '      }';
            html += '    }';
            html += '  }';
            html += '  if (found) {';
            html += '    selectBinForQty(found.id, found.name, found.qty);';
            html += '  } else {';
            html += '    fb.className = "feedback error"; fb.textContent = "Bin not found or no inventory: " + val;';
            html += '  }';
            html += '}';

            html += 'function proceedFromBin() {';
            html += '  if (state.pickedBins.length === 0) return;';
            // Store the first bin as currentBin for backward compat, but pickedBins has all
            html += '  state.currentBin = state.pickedBins[0];';
            html += '  if (usePickCarton) {';
            html += '    setupCartonPage();';
            html += '    showPage("carton");';
            html += '  } else {';
            html += '    addItemWithoutCarton();';
            html += '  }';
            html += '}';

            // ==================== SERIAL PAGE ====================
            html += 'function setupSerialPage() {';
            html += '  var task = state.currentTask;';
            html += '  document.getElementById("serialItemCard").innerHTML = "<div class=\\"item-name\\">" + task.itemName + "</div><span class=\\"tag serial\\">Serialized</span>";';
            html += '  document.getElementById("serialQtyNeeded").textContent = state.currentQty;';
            html += '  document.getElementById("serialQtySelected").textContent = "0";';
            html += '  document.getElementById("serialNextBtn").disabled = true;';
            html += '  state.currentSerials = [];';
            html += '  updateSelectedSerialsUI();';
            html += '  loadSerialsForItem(task.itemId);';
            html += '}';

            html += 'function loadSerialsForItem(itemId) {';
            html += '  document.getElementById("serialList").innerHTML = "<div style=\\"text-align:center;color:#64748b;padding:20px;\\">Loading...</div>";';
            html += '  fetch("' + getSuiteletUrl('get_serials_for_item') + '&item_id=" + itemId + "&location_id=" + locationId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(serials) {';
            html += '      state.availableSerials = serials;';
            html += '      var listHtml = "";';
            html += '      serials.forEach(function(s, idx) {';
            html += '        listHtml += "<div class=\\"serial-item\\" data-serial=\\"" + s.serial + "\\" data-bin-id=\\"" + s.binId + "\\" data-bin-name=\\"" + s.binName + "\\" onclick=\\"toggleSerial(" + idx + ")\\">";';
            html += '        listHtml += "<div><span class=\\"serial-num\\">" + s.serial + "</span><span class=\\"serial-bin\\"> • " + s.binName + "</span></div>";';
            html += '        listHtml += "<span class=\\"check\\">✓</span>";';
            html += '        listHtml += "</div>";';
            html += '      });';
            html += '      if (serials.length === 0) listHtml = "<div style=\\"text-align:center;color:#64748b;padding:20px;\\">No serial numbers available</div>";';
            html += '      document.getElementById("serialList").innerHTML = listHtml;';
            html += '    });';
            html += '}';

            html += 'function toggleSerial(idx) {';
            html += '  var serial = state.availableSerials[idx];';
            html += '  var existing = state.currentSerials.findIndex(function(s) { return s.serial === serial.serial; });';
            html += '  if (existing >= 0) {';
            html += '    state.currentSerials.splice(existing, 1);';
            html += '  } else if (state.currentSerials.length < state.currentQty) {';
            html += '    state.currentSerials.push(serial);';
            html += '  }';
            html += '  updateSelectedSerialsUI();';
            html += '  updateSerialListUI();';
            html += '}';

            html += 'function updateSelectedSerialsUI() {';
            html += '  document.getElementById("serialQtySelected").textContent = state.currentSerials.length;';
            html += '  var section = document.getElementById("selectedSerialsSection");';
            html += '  var tags = document.getElementById("selectedSerialTags");';
            html += '  if (state.currentSerials.length > 0) {';
            html += '    section.style.display = "block";';
            html += '    tags.innerHTML = state.currentSerials.map(function(s) { return "<span class=\\"selected-serial-tag\\">" + s.serial + "</span>"; }).join("");';
            html += '  } else {';
            html += '    section.style.display = "none";';
            html += '  }';
            html += '  var allSelected = state.currentSerials.length >= state.currentQty;';
            html += '  document.getElementById("serialNextBtn").disabled = !allSelected;';
            // Auto-advance when all serials selected
            html += '  if (allSelected) { setTimeout(function() { proceedFromSerial(); }, 500); }';
            html += '}';

            html += 'function updateSerialListUI() {';
            html += '  var items = document.querySelectorAll(".serial-item");';
            html += '  items.forEach(function(item) {';
            html += '    var serial = item.getAttribute("data-serial");';
            html += '    var isSelected = state.currentSerials.some(function(s) { return s.serial === serial; });';
            html += '    item.classList.toggle("selected", isSelected);';
            html += '  });';
            html += '}';

            html += 'function openSerialScanner() { openLiveScanner("serial", handleSerialScan); }';

            html += 'document.getElementById("serialInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); handleSerialScan(this.value); this.value = ""; }';
            html += '});';

            // Auto-detect barcode scanner for serial
            html += 'setupScannerDetection("serialInput", handleSerialScan);';

            html += 'function handleSerialScan(val) {';
            html += '  if (!val) return;';
            html += '  var fb = document.getElementById("serialFeedback");';
            html += '  var found = state.availableSerials.find(function(s) { return s.serial.toUpperCase() === val.toUpperCase(); });';
            html += '  if (!found) { fb.className = "feedback error"; fb.textContent = "Serial not found: " + val; return; }';
            html += '  var existing = state.currentSerials.find(function(s) { return s.serial === found.serial; });';
            html += '  if (existing) { fb.className = "feedback error"; fb.textContent = "Already selected"; return; }';
            html += '  if (state.currentSerials.length >= state.currentQty) { fb.className = "feedback error"; fb.textContent = "Already selected " + state.currentQty + " serials"; return; }';
            html += '  state.currentSerials.push(found);';
            html += '  fb.className = "feedback success"; fb.textContent = "Added: " + found.serial;';
            html += '  updateSelectedSerialsUI();';
            html += '  updateSerialListUI();';
            html += '}';

            html += 'function proceedFromSerial() {';
            html += '  if (state.currentSerials.length < state.currentQty) return;';
            html += '  if (usePickCarton) {';
            html += '    setupCartonPage();';
            html += '    showPage("carton");';
            html += '  } else {';
            html += '    addItemWithoutCarton();';
            html += '  }';
            html += '}';

            // ==================== CARTON PAGE ====================
            html += 'function setupCartonPage() {';
            html += '  var task = state.currentTask;';
            html += '  var binInfo = state.currentBin ? " from " + state.currentBin.name : "";';
            html += '  if (state.currentSerials.length > 0) binInfo = " (" + state.currentSerials.length + " serials)";';
            html += '  document.getElementById("cartonItemCard").innerHTML = "<div class=\\"item-name\\">" + task.itemName + "</div><div class=\\"item-desc\\">Qty: " + state.currentQty + binInfo + "</div>";';
            html += '  state.currentCarton = null;';
            html += '  document.getElementById("cartonFeedback").className = "feedback";';
            html += '  document.getElementById("cartonFeedback").textContent = "";';
            // Pre-select last used carton if available
            html += '  if (state.lastUsedCarton) {';
            html += '    document.getElementById("cartonFeedback").className = "feedback success";';
            html += '    document.getElementById("cartonFeedback").textContent = "Last used: " + state.lastUsedCarton.name + " (scan or select to use)";';
            html += '  }';
            html += '  loadCartons();';
            html += '}';

            html += 'function loadCartons() {';
            html += '  document.getElementById("cartonGrid").innerHTML = "<div style=\\"color:#64748b;\\">Loading...</div>";';
            html += '  fetch("' + getSuiteletUrl('get_cartons') + '&location_id=" + locationId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(cartons) {';
            html += '      state.cartons = cartons;';
            html += '      var gridHtml = "";';
            html += '      cartons.forEach(function(c) {';
            html += '        var isLastUsed = state.lastUsedCarton && state.lastUsedCarton.id == c.id ? " selected" : "";';
            html += '        gridHtml += "<button type=\\"button\\" class=\\"carton-btn" + isLastUsed + "\\" data-carton-id=\\"" + c.id + "\\" onclick=\\"selectCarton(\\\'" + c.id + "\\\', \\\'" + c.name + "\\\')\\">" + c.name + "</button>";';
            html += '      });';
            html += '      if (cartons.length === 0) gridHtml = "<div style=\\"color:#64748b;\\">No cartons yet. Type name and press Enter or click + to create.</div>";';
            html += '      document.getElementById("cartonGrid").innerHTML = gridHtml;';
            html += '    })';
            html += '    .catch(function(e) { console.error("Load cartons error:", e); });';
            html += '}';

            html += 'function selectCarton(cartonId, cartonName) {';
            html += '  state.currentCarton = { id: cartonId, name: cartonName };';
            html += '  state.lastUsedCarton = { id: cartonId, name: cartonName };'; // Remember for next item
            html += '  document.getElementById("cartonFeedback").className = "feedback success";';
            html += '  document.getElementById("cartonFeedback").textContent = "Selected: " + cartonName;';
            html += '  document.querySelectorAll(".carton-btn").forEach(function(btn) {';
            html += '    btn.classList.toggle("selected", btn.getAttribute("data-carton-id") == cartonId);';
            html += '  });';
            // Always auto-add and advance when carton selected
            html += '  setTimeout(function() { confirmAndAddItem(); }, 300);';
            html += '}';

            html += 'function openCartonScanner() { openLiveScanner("carton", handleCartonScan); }';

            html += 'document.getElementById("cartonInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); handleCartonInput(this.value); }';
            html += '});';

            // Handle carton input - select existing or create new on Enter
            html += 'function handleCartonInput(val) {';
            html += '  if (!val || val.trim().length < 2) return;';
            html += '  val = val.trim();';
            html += '  var fb = document.getElementById("cartonFeedback");';
            html += '  var found = state.cartons.find(function(c) { return c.name.toUpperCase() === val.toUpperCase(); });';
            html += '  if (found) {';
            html += '    document.getElementById("cartonInput").value = "";';
            html += '    selectCarton(found.id, found.name);';
            html += '  } else {';
            // Create new carton if not found
            html += '    fb.innerHTML = "<span style=\\"color:#3b82f6;\\">Creating carton...</span>";';
            html += '    createCartonWithName(val);';
            html += '  }';
            html += '}';

            // Handle barcode scan for carton
            html += 'function handleCartonScan(val) {';
            html += '  if (!val || val.trim().length < 3) return;';
            html += '  val = val.trim();';
            html += '  var found = state.cartons.find(function(c) { return c.name.toUpperCase() === val.toUpperCase(); });';
            html += '  if (found) {';
            html += '    selectCarton(found.id, found.name);';
            html += '  } else {';
            html += '    document.getElementById("cartonFeedback").className = "feedback error";';
            html += '    document.getElementById("cartonFeedback").textContent = "Carton not found: " + val;';
            html += '  }';
            html += '}';

            // Create carton with specific name (called from handleCartonInput)
            html += 'function createCartonWithName(name) {';
            html += '  fetch("' + getSuiteletUrl('create_carton') + '&carton_name=" + encodeURIComponent(name) + "&location_id=" + locationId, { method: "POST" })';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      if (data.success) {';
            html += '        state.cartons.unshift({ id: data.cartonId, name: data.cartonName });';
            html += '        document.getElementById("cartonInput").value = "";';
            html += '        document.getElementById("cartonFeedback").className = "feedback success";';
            html += '        document.getElementById("cartonFeedback").textContent = data.existed ? "Selected: " + data.cartonName : "Created: " + data.cartonName;';
            html += '        loadCartons();';
            html += '        selectCarton(data.cartonId, data.cartonName);';
            html += '      } else {';
            html += '        document.getElementById("cartonFeedback").className = "feedback error";';
            html += '        document.getElementById("cartonFeedback").textContent = data.message;';
            html += '      }';
            html += '    })';
            html += '    .catch(function(e) { document.getElementById("cartonFeedback").textContent = "Error: " + e; });';
            html += '}';

            html += 'function createNewCarton() {';
            html += '  var name = document.getElementById("cartonInput").value.trim();';
            html += '  if (!name) { name = prompt("Enter carton name:"); }';
            html += '  if (!name) return;';
            html += '  createCartonWithName(name);';
            html += '}';

            html += 'function goBackFromCarton() {';
            html += '  if (state.currentTask.isSerialized) {';
            html += '    showPage("serial");';
            html += '  } else if (state.currentTask.useBins && locationHasBins) {';
            html += '    showPage("bin");';
            html += '  } else {';
            html += '    showPage("qty");';
            html += '  }';
            html += '}';

            // ==================== ADD ITEM TO PICKED LIST ====================
            html += 'function confirmAndAddItem() {';
            html += '  if (!state.currentCarton) return;';
            // Use pickedBins array for multiple bin picks
            html += '  var bins = state.pickedBins && state.pickedBins.length > 0 ? state.pickedBins : (state.currentBin ? [state.currentBin] : []);';
            // Format bins for display
            html += '  var binNames = bins.map(function(b) { return b.name + "(" + b.qty + ")"; }).join(", ");';
            html += '  var item = {';
            html += '    taskId: state.currentTask.taskId,';
            html += '    itemId: state.currentTask.itemId,';
            html += '    itemName: state.currentTask.itemName,';
            html += '    description: state.currentTask.itemDescription || "",';
            html += '    qty: state.currentQty,';
            html += '    binId: bins.length > 0 ? bins[0].id : null,'; // Primary bin for backward compat
            html += '    binName: binNames || null,'; // Show all bin names
            html += '    bins: bins,'; // Full bin array with quantities
            html += '    serials: state.currentSerials.map(function(s) { return { serial: s.serial, serialId: s.serialId, binId: s.binId, binName: s.binName }; }),';
            html += '    cartonId: state.currentCarton.id,';
            html += '    cartonName: state.currentCarton.name';
            html += '  };';
            html += '  state.pickedItems.push(item);';
            // Reset pickedBins for next item
            html += '  state.pickedBins = [];';
            html += '  savePickedItemsToCache();';
            html += '  updatePickedCountUI();';
            html += '  updateItemListUI();';
            html += '  showToast("Added " + item.qty + "x " + item.itemName + " to " + item.cartonName);';
            // Check if there are more items to pick
            html += '  var hasMore = tasks.some(function(t) {';
            html += '    var remaining = t.pickQty - t.pickedQty - getPickedQtyForTask(t.taskId);';
            html += '    return remaining > 0;';
            html += '  });';
            html += '  if (hasMore) {';
            html += '    showPage("item");';
            html += '  } else {';
            html += '    showSummary();';
            html += '  }';
            html += '}';

            // Add item without carton selection (when usePickCarton is false)
            html += 'function addItemWithoutCarton() {';
            html += '  var bins = state.pickedBins && state.pickedBins.length > 0 ? state.pickedBins : (state.currentBin ? [state.currentBin] : []);';
            html += '  var binNames = bins.map(function(b) { return b.name + "(" + b.qty + ")"; }).join(", ");';
            html += '  var item = {';
            html += '    taskId: state.currentTask.taskId,';
            html += '    itemId: state.currentTask.itemId,';
            html += '    itemName: state.currentTask.itemName,';
            html += '    description: state.currentTask.itemDescription || "",';
            html += '    qty: state.currentQty,';
            html += '    binId: bins.length > 0 ? bins[0].id : null,';
            html += '    binName: binNames || null,';
            html += '    bins: bins,';
            html += '    serials: state.currentSerials.map(function(s) { return { serial: s.serial, serialId: s.serialId, binId: s.binId, binName: s.binName }; }),';
            html += '    cartonId: null,';
            html += '    cartonName: null';
            html += '  };';
            html += '  state.pickedItems.push(item);';
            html += '  state.pickedBins = [];';
            html += '  savePickedItemsToCache();';
            html += '  updatePickedCountUI();';
            html += '  updateItemListUI();';
            html += '  showToast("Added " + item.qty + "x " + item.itemName);';
            html += '  var hasMore = tasks.some(function(t) {';
            html += '    var remaining = t.pickQty - t.pickedQty - getPickedQtyForTask(t.taskId);';
            html += '    return remaining > 0;';
            html += '  });';
            html += '  if (hasMore) {';
            html += '    showPage("item");';
            html += '  } else {';
            html += '    showSummary();';
            html += '  }';
            html += '}';

            html += 'function updatePickedCountUI() {';
            html += '  document.getElementById("pickedCount").textContent = state.pickedItems.length;';
            // Enable/disable Create IF button based on picked items
            html += '  var createIfBtn = document.getElementById("createIfBtnCarton");';
            html += '  var createIfHint = document.getElementById("createIfHint");';
            html += '  if (state.pickedItems.length > 0) {';
            html += '    if (createIfBtn) { createIfBtn.disabled = false; createIfBtn.style.opacity = "1"; createIfBtn.style.cursor = "pointer"; }';
            html += '    if (createIfHint) createIfHint.style.display = "none";';
            html += '  } else {';
            html += '    if (createIfBtn) { createIfBtn.disabled = true; createIfBtn.style.opacity = "0.5"; createIfBtn.style.cursor = "not-allowed"; }';
            html += '    if (createIfHint) createIfHint.style.display = "block";';
            html += '  }';
            html += '}';

            html += 'function updateItemListUI() {';
            html += '  tasks.forEach(function(t, idx) {';
            html += '    var picked = getPickedQtyForTask(t.taskId);';
            html += '    var remaining = t.pickQty - t.pickedQty - picked;';
            html += '    var qtyEl = document.getElementById("itemRowQty_" + idx);';
            html += '    var rowEl = document.querySelector(".item-row[data-idx=\\"" + idx + "\\"]");';
            html += '    if (qtyEl) qtyEl.textContent = remaining;';
            html += '    if (rowEl) {';
            html += '      if (remaining <= 0) {';
            html += '        rowEl.style.display = "none";'; // Hide fully picked items
            html += '        rowEl.classList.add("picked");';
            html += '      } else {';
            html += '        rowEl.style.display = "";'; // Show items that need picking
            html += '        rowEl.classList.remove("picked");';
            html += '      }';
            html += '    }';
            html += '  });';
            html += '}';

            html += 'function showToast(msg) {';
            html += '  var toast = document.getElementById("successToast");';
            html += '  document.getElementById("toastText").textContent = msg;';
            html += '  toast.classList.add("show");';
            html += '  setTimeout(function() { toast.classList.remove("show"); }, 2000);';
            html += '}';

            // ==================== SUMMARY ====================
            html += 'function showSummary() {';
            html += '  document.getElementById("summaryOverlay").classList.add("open");';
            html += '  renderSummary();';
            html += '}';

            html += 'function hideSummary() {';
            html += '  document.getElementById("summaryOverlay").classList.remove("open");';
            html += '}';

            html += 'function renderSummary() {';
            html += '  var body = document.getElementById("summaryBody");';
            html += '  if (state.pickedItems.length === 0) {';
            html += '    body.innerHTML = "<div style=\\"text-align:center;color:#64748b;padding:40px;\\">No items picked yet</div>";';
            html += '    document.getElementById("submitIfBtn").disabled = true;';
            html += '    return;';
            html += '  }';
            html += '  var html = "";';
            // Group by carton if carton mode is enabled, otherwise just list items
            html += '  if (usePickCarton) {';
            html += '    var byCarton = {};';
            html += '    state.pickedItems.forEach(function(item, idx) {';
            html += '      item._idx = idx;';
            html += '      var cname = item.cartonName || "No Carton";';
            html += '      if (!byCarton[cname]) byCarton[cname] = [];';
            html += '      byCarton[cname].push(item);';
            html += '    });';
            html += '    Object.keys(byCarton).forEach(function(cartonName) {';
            html += '      html += "<div class=\\"summary-carton\\"><div class=\\"summary-carton-title\\">Carton</div><div class=\\"summary-carton-name\\">" + cartonName + "</div></div>";';
            html += '      byCarton[cartonName].forEach(function(item) {';
            html += '        var details = "Qty: " + item.qty;';
            html += '        if (item.binName) details += " • Bin: " + item.binName;';
            html += '        if (item.serials.length > 0) details += " • " + item.serials.length + " serials";';
            html += '        html += "<div class=\\"summary-item\\">";';
            html += '        html += "<div class=\\"summary-item-info\\"><span class=\\"summary-item-name\\">" + item.itemName + "</span><span class=\\"summary-item-details\\">" + details + "</span></div>";';
            html += '        html += "<div style=\\"display:flex;align-items:center;gap:6px;\\">";';
            html += '        html += "<span class=\\"summary-item-qty\\">" + item.qty + "</span>";';
            html += '        html += "<button type=\\"button\\" class=\\"edit-carton-btn\\" onclick=\\"showChangeCartonModal(" + item._idx + ")\\" title=\\"Change Carton\\">📦</button>";';
            html += '        html += "<button type=\\"button\\" class=\\"remove-item-btn\\" onclick=\\"removePickedItem(" + item._idx + ")\\" title=\\"Remove\\">×</button>";';
            html += '        html += "</div></div>";';
            html += '      });';
            html += '    });';
            html += '  } else {';
            html += '    state.pickedItems.forEach(function(item, idx) {';
            html += '      item._idx = idx;';
            html += '      var details = "Qty: " + item.qty;';
            html += '      if (item.binName) details += " • Bin: " + item.binName;';
            html += '      if (item.serials.length > 0) details += " • " + item.serials.length + " serials";';
            html += '      html += "<div class=\\"summary-item\\">";';
            html += '      html += "<div class=\\"summary-item-info\\"><span class=\\"summary-item-name\\">" + item.itemName + "</span><span class=\\"summary-item-details\\">" + details + "</span></div>";';
            html += '      html += "<div style=\\"display:flex;align-items:center;gap:6px;\\">";';
            html += '      html += "<span class=\\"summary-item-qty\\">" + item.qty + "</span>";';
            html += '      html += "<button type=\\"button\\" class=\\"remove-item-btn\\" onclick=\\"removePickedItem(" + idx + ")\\" title=\\"Remove\\">×</button>";';
            html += '      html += "</div></div>";';
            html += '    });';
            html += '  }';
            html += '  body.innerHTML = html;';
            html += '  updateSubmitButton();';
            html += '}';

            // Remove picked item function
            html += 'function removePickedItem(idx) {';
            html += '  if (idx >= 0 && idx < state.pickedItems.length) {';
            html += '    var removed = state.pickedItems.splice(idx, 1)[0];';
            html += '    savePickedItemsToCache();';
            html += '    updatePickedCountUI();';
            html += '    updateItemListUI();';
            html += '    renderSummary();';
            html += '    showToast("Removed " + removed.itemName);';
            html += '  }';
            html += '}';

            // Show change carton modal (only if carton mode enabled)
            html += 'if (usePickCarton) {';
            html += '  var changingCartonIdx = null;';
            html += '  window.showChangeCartonModal = function(idx) {';
            html += '    changingCartonIdx = idx;';
            html += '    var item = state.pickedItems[idx];';
            html += '    var modal = document.getElementById("changeCartonModal");';
            html += '    document.getElementById("changeCartonItemName").textContent = item.itemName;';
            html += '    document.getElementById("changeCartonCurrent").textContent = item.cartonName;';
            html += '    var gridHtml = "";';
            html += '    state.cartons.forEach(function(c) {';
            html += '      var selected = c.name === item.cartonName ? " selected" : "";';
            html += '      gridHtml += "<button type=\\"button\\" class=\\"carton-btn" + selected + "\\" onclick=\\"confirmChangeCarton(\\\'" + c.id + "\\\', \\\'" + c.name + "\\\')\\">" + c.name + "</button>";';
            html += '    });';
            html += '    document.getElementById("changeCartonGrid").innerHTML = gridHtml;';
            html += '    modal.classList.add("open");';
            html += '  };';
            html += '  window.hideChangeCartonModal = function() {';
            html += '    document.getElementById("changeCartonModal").classList.remove("open");';
            html += '    changingCartonIdx = null;';
            html += '  };';
            html += '  window.confirmChangeCarton = function(cartonId, cartonName) {';
            html += '    if (changingCartonIdx !== null && changingCartonIdx >= 0) {';
            html += '      state.pickedItems[changingCartonIdx].cartonId = cartonId;';
            html += '      state.pickedItems[changingCartonIdx].cartonName = cartonName;';
            html += '      savePickedItemsToCache();';
            html += '      renderSummary();';
            html += '      hideChangeCartonModal();';
            html += '      showToast("Carton changed to " + cartonName);';
            html += '    }';
            html += '  };';
            html += '}';

            // Staging bin functions (only if useObBin is true)
            html += 'if (useObBin) {';
            html += '  window.selectStagingBin = function(binId, binName) {';
            html += '    state.selectedStagingBin = { id: binId, name: binName };';
            html += '    document.querySelectorAll(".staging-bin-btn").forEach(function(btn) {';
            html += '      btn.classList.remove("selected");';
            html += '      if (btn.textContent === binName) btn.classList.add("selected");';
            html += '    });';
            html += '    var fb = document.getElementById("stagingBinFeedback");';
            html += '    fb.className = "feedback success";';
            html += '    fb.textContent = "Selected: " + binName;';
            html += '    updateSubmitButton();';
            html += '  };';
            html += '  window.openStagingBinScanner = function() { openLiveScanner("staging", handleStagingBinScan); };';
            html += '  window.handleStagingBinScan = function(val) {';
            html += '    if (!val || val.trim().length < 2) return;';
            html += '    val = val.trim().toUpperCase();';
            html += '    var found = stagingBins.find(function(b) { return b.name.toUpperCase() === val; });';
            html += '    if (found) {';
            html += '      selectStagingBin(found.id, found.name);';
            html += '      document.getElementById("stagingBinInput").value = "";';
            html += '    } else {';
            html += '      document.getElementById("stagingBinFeedback").className = "feedback error";';
            html += '      document.getElementById("stagingBinFeedback").textContent = "Staging bin not found: " + val;';
            html += '    }';
            html += '  };';
            html += '  document.getElementById("stagingBinInput").addEventListener("keypress", function(e) {';
            html += '    if (e.key === "Enter") { e.preventDefault(); handleStagingBinScan(this.value); }';
            html += '  });';
            html += '}';

            html += 'function updateSubmitButton() {';
            html += '  var canSubmit = state.pickedItems.length > 0 && (useObBin ? state.selectedStagingBin : true);';
            html += '  document.getElementById("submitIfBtn").disabled = !canSubmit;';
            html += '}';

            // ==================== SUBMIT ITEM FULFILLMENT ====================
            html += 'function submitItemFulfillment() {';
            html += '  if ((useObBin && !state.selectedStagingBin) || state.pickedItems.length === 0) return;';
            html += '  document.getElementById("submitIfBtn").disabled = true;';
            html += '  document.getElementById("submitIfBtn").textContent = "Processing...";';
            html += '  var data = {';
            html += '    batchId: batchId,';
            html += '    soId: soId,';
            html += '    locationId: locationId,';
            html += '    stagingBinId: state.selectedStagingBin ? state.selectedStagingBin.id : null,';
            html += '    pickedItems: state.pickedItems';
            html += '  };';
            html += '  var form = document.createElement("form");';
            html += '  form.method = "POST";';
            html += '  form.action = "' + getSuiteletUrl('process_create_if') + '";';
            html += '  var input = document.createElement("input");';
            html += '  input.type = "hidden";';
            html += '  input.name = "pick_data";';
            html += '  input.value = JSON.stringify(data);';
            html += '  form.appendChild(input);';
            html += '  document.body.appendChild(form);';
            html += '  form.submit();';
            html += '}';

            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Confirm pick action
         */
        function confirmPick(request, response) {
            var params = request.parameters;
            var taskId = params.task_id;
            var pickedQty = parseFloat(params.picked_qty) || 0;
            var batchId = params.batch_id;
            var soId = params.so_id;
            var serials = params.serials || '';

            try {
                // Update pick task
                var pickTask = record.load({type: 'customrecord_wms_pick_task', id: taskId});
                var originalPickQty = parseFloat(pickTask.getValue('custrecord_wpt_pick_qty')) || 0;

                pickTask.setValue({fieldId: 'custrecord_wpt_picked_qty', value: pickedQty});
                pickTask.setValue({fieldId: 'custrecord_wpt_picked_by', value: runtime.getCurrentUser().id});
                pickTask.setValue({fieldId: 'custrecord_wpt_picked_date', value: new Date()});

                // Set status based on qty
                if (pickedQty >= originalPickQty) {
                    pickTask.setValue({fieldId: 'custrecord_wpt_status', value: '3'}); // Picked
                } else if (pickedQty > 0) {
                    pickTask.setValue({fieldId: 'custrecord_wpt_status', value: '4'}); // Partial
                }

                // Store serials if provided (could create inventory detail later)
                if (serials) {
                    // Could store in a memo field or create inventory assignment records
                    log.debug('Serials Picked', 'Task: ' + taskId + ', Serials: ' + serials);
                }

                pickTask.save();

                log.audit('Pick Confirmed', 'Task: ' + taskId + ', Qty: ' + pickedQty);

            } catch(e) {
                log.error('Confirm Pick Error', e);
            }

            // Redirect back to order picking screen
            response.write('<script>window.location.href="' + getSuiteletUrl('pick_order', {batch_id: batchId, so_id: soId}) + '";</script>');
        }

        /**
         * Complete order
         */
        function completeOrder(request, response) {
            var params = request.parameters;
            var batchId = params.batch_id;
            var soId = params.so_id;

            // Just redirect back to picking screen for now
            response.write('<script>window.location.href="' + getSuiteletUrl('picking', {batch_id: batchId}) + '";</script>');
        }

        /**
         * Complete batch - mark as completed
         */
        function completeBatch(response, params) {
            var batchId = params.batch_id;

            try {
                // Verify all tasks are picked
                var allPicked = true;
                var ptSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: [
                        ['custrecord_wpt_batch', 'anyof', batchId],
                        'AND',
                        ['custrecord_wpt_status', 'noneof', [3, 5]] // Not Picked, Not Cancelled
                    ],
                    columns: ['internalid']
                });

                ptSearch.run().each(function() {
                    allPicked = false;
                    return false;
                });

                if (!allPicked) {
                    response.write('<script>alert("Cannot complete batch - not all items are picked");history.back();</script>');
                    return;
                }

                // Update batch status
                record.submitFields({
                    type: 'customrecord_wms_pick_batch',
                    id: batchId,
                    values: {
                        custrecord_wpb_status: '3', // Completed
                        custrecord_wpb_completed_date: new Date()
                    }
                });

                log.audit('Batch Completed', 'Batch ID: ' + batchId);

                // Redirect to success page or filters
                response.write(getHeader('Batch Complete', false) +
                    '<div class="success-page">' +
                    '<div class="success-icon">✓</div>' +
                    '<h2>Batch Completed!</h2>' +
                    '<p>All items have been picked successfully.</p>' +
                    '<a href="' + getSuiteletUrl('filters') + '" class="btn btn-primary">Create New Wave</a>' +
                    '</div>' +
                    getFooter());

            } catch(e) {
                log.error('Complete Batch Error', e);
                response.write('<script>alert("Error completing batch: ' + e.message + '");history.back();</script>');
            }
        }

        /**
         * Cancel pick task - release qty back to available
         */
        function cancelPickTask(request, response) {
            var params = request.parameters;
            var taskId = params.task_id;
            var batchId = params.batch_id;

            try {
                // Update pick task status to Cancelled
                record.submitFields({
                    type: 'customrecord_wms_pick_task',
                    id: taskId,
                    values: {
                        custrecord_wpt_status: '5' // Cancelled
                    }
                });

                log.audit('Pick Task Cancelled', 'Task ID: ' + taskId);

            } catch(e) {
                log.error('Cancel Task Error', e);
            }

            // Redirect back to picking screen
            response.write('<script>window.location.href="' + getSuiteletUrl('picking', {batch_id: batchId}) + '";</script>');
        }

        // ==================== NEW PICKING WORKFLOW ====================

        /**
         * Start Picking Page - Scan/Select Batch (like Receiving)
         */
        function renderStartPickingPage(response, params) {
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;

            var html = getHeader('Start Picking', true);

            // Location Bar
            html += '<div class="location-bar" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#f8fafc;border-radius:8px;margin-bottom:16px;">';
            html += '<div style="display:flex;align-items:center;gap:8px;">';
            html += '<span>📍</span>';
            html += '<span style="font-weight:600;">' + locationName + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('landing', {location_id: locationId, location_name: locationName}) + '" style="color:#3b82f6;">← Back</a>';
            html += '</div>';

            html += '<div class="pick-container" style="max-width:500px;margin:0 auto;padding:20px;">';

            // Title
            html += '<div style="text-align:center;margin-bottom:24px;">';
            html += '<h1 style="font-size:24px;font-weight:700;color:#1e293b;margin:0 0 8px 0;">Start Picking</h1>';
            html += '<p style="color:#64748b;margin:0;">Scan or select a batch to begin</p>';
            html += '</div>';

            // Scan Input Section - accepts both Batch and SO numbers
            html += '<div class="scan-section" style="background:#fff;border-radius:12px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:20px;">';
            html += '<label style="display:block;font-weight:600;margin-bottom:8px;color:#374151;">Scan Batch or SO Barcode</label>';
            html += '<div style="display:flex;gap:8px;">';
            html += '<input type="text" id="batchInput" placeholder="Scan batch or SO number..." style="flex:1;padding:12px;border:2px solid #e5e7eb;border-radius:8px;font-size:16px;" autocomplete="off">';
            html += '<button type="button" onclick="openBatchScanner()" style="padding:12px 16px;background:#3b82f6;color:#fff;border:none;border-radius:8px;cursor:pointer;">📷</button>';
            html += '</div>';
            html += '<div id="batchFeedback" style="margin-top:8px;font-size:14px;"></div>';
            html += '<div style="margin-top:8px;font-size:12px;color:#94a3b8;">Tip: Scan batch to see all orders, or scan SO to pick specific order</div>';
            html += '</div>';

            // OR Divider
            html += '<div style="text-align:center;margin:20px 0;color:#94a3b8;font-size:14px;">— OR select from list —</div>';

            // Released Batches List
            var batches = pickingUtils.getReleasedBatches(locationId);

            html += '<div class="batch-list" style="display:flex;flex-direction:column;gap:12px;">';

            if (batches.length === 0) {
                html += '<div style="text-align:center;padding:40px;background:#f8fafc;border-radius:12px;">';
                html += '<div style="font-size:48px;margin-bottom:16px;">📭</div>';
                html += '<p style="color:#64748b;">No batches available for picking</p>';
                html += '</div>';
            } else {
                batches.forEach(function(batch) {
                    html += '<a href="' + getSuiteletUrl('picking', {batch_id: batch.id, location_id: locationId, location_name: locationName}) + '" class="batch-item" style="display:flex;justify-content:space-between;align-items:center;padding:16px;background:#fff;border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,0.08);text-decoration:none;color:inherit;">';
                    html += '<div>';
                    html += '<div style="font-weight:600;color:#1e293b;">' + batch.batchNumber + '</div>';
                    html += '<div style="font-size:13px;color:#64748b;">' + batch.orderCount + ' orders • ' + batch.lineCount + ' lines</div>';
                    html += '</div>';
                    html += '<span style="color:#3b82f6;font-size:20px;">→</span>';
                    html += '</a>';
                });
            }

            html += '</div>';
            html += '</div>'; // pick-container

            // Universal Camera Scanner Modal
            html += getCameraScannerModal();

            // JavaScript
            html += '<script>';
            html += 'var locationId = "' + locationId + '";';
            html += 'var locationName = "' + encodeURIComponent(locationName) + '";';

            // Universal scanner script
            html += getUniversalScannerScript();

            // Batch input handler
            html += 'document.getElementById("batchInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); handleBatchScan(this.value); }';
            html += '});';

            // Auto-focus on input
            html += 'document.getElementById("batchInput").focus();';

            html += 'function openBatchScanner() {';
            html += '  openLiveScanner("batch", handleBatchScan);';
            html += '}';

            html += 'function handleBatchScan(value) {';
            html += '  if (!value) return;';
            html += '  value = value.trim();';
            html += '  document.getElementById("batchInput").value = value;';
            html += '  var fb = document.getElementById("batchFeedback");';
            html += '  fb.innerHTML = "<span style=\\"color:#3b82f6;\\">Searching...</span>";';
            html += '  var upperVal = value.toUpperCase();';
            html += '  if (upperVal.indexOf("SO") === 0 || /^\\d{6,}$/.test(value)) {';
            // SO number detected - validate as SO
            html += '    fetch("' + getSuiteletUrl('validate_so') + '&so_number=" + encodeURIComponent(value) + "&location_id=" + locationId)';
            html += '      .then(function(r) { return r.json(); })';
            html += '      .then(function(data) {';
            html += '        if (data.success) {';
            html += '          fb.innerHTML = "<span style=\\"color:#22c55e;\\">Found SO: " + data.soNumber + "</span>";';
            html += '          setTimeout(function() {';
            html += '            window.location.href = "' + getSuiteletUrl('pick_order') + '&batch_id=" + data.batchId + "&so_id=" + data.soId + "&location_id=" + locationId + "&location_name=" + locationName;';
            html += '          }, 500);';
            html += '        } else {';
            // If SO validation fails, try batch validation as fallback
            html += '          tryBatchValidation(value, fb);';
            html += '        }';
            html += '      });';
            html += '  } else {';
            html += '    tryBatchValidation(value, fb);';
            html += '  }';
            html += '}';

            // Separate function for batch validation
            html += 'function tryBatchValidation(value, fb) {';
            html += '  fetch("' + getSuiteletUrl('validate_batch') + '&batch_number=" + encodeURIComponent(value) + "&location_id=" + locationId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      if (data.success) {';
            html += '        fb.innerHTML = "<span style=\\"color:#22c55e;\\">Found Batch: " + data.batchNumber + "</span>";';
            html += '        setTimeout(function() {';
            html += '          window.location.href = "' + getSuiteletUrl('picking') + '&batch_id=" + data.batchId + "&location_id=" + locationId + "&location_name=" + locationName;';
            html += '        }, 500);';
            html += '      } else {';
            html += '        fb.innerHTML = "<span style=\\"color:#ef4444;\\">Not found. Try batch or SO number.</span>";';
            html += '      }';
            html += '    });';
            html += '}';

            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Render Pick Item Page - Pick individual item with qty/bin/serial
         */
        function renderPickItemPage(response, params) {
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;
            var taskId = params.task_id;
            var batchId = params.batch_id;
            var soId = params.so_id;

            if (!taskId) {
                response.write('<script>window.location.href="' + getSuiteletUrl('picking', {batch_id: batchId, location_id: locationId}) + '";</script>');
                return;
            }

            // Load task details
            var task = record.load({type: 'customrecord_wms_pick_task', id: taskId});
            var itemId = task.getValue('custrecord_wpt_item');
            var itemName = task.getText('custrecord_wpt_item');
            var pickQty = parseFloat(task.getValue('custrecord_wpt_pick_qty')) || 0;
            var pickedQty = parseFloat(task.getValue('custrecord_wpt_picked_qty')) || 0;
            var remainingQty = pickQty - pickedQty;
            var isSerialized = task.getValue('custrecord_wpt_is_serialized');
            var soNumber = '';

            // Get SO number
            try {
                var soLookup = search.lookupFields({
                    type: search.Type.SALES_ORDER,
                    id: soId,
                    columns: ['tranid']
                });
                soNumber = soLookup.tranid;
            } catch(e) {}

            var html = getHeader('Pick Item', true);

            // Back link
            html += '<div style="padding:12px 16px;">';
            html += '<a href="' + getSuiteletUrl('pick_order', {batch_id: batchId, so_id: soId, location_id: locationId, location_name: locationName}) + '" style="color:#3b82f6;text-decoration:none;">← Back to ' + soNumber + '</a>';
            html += '</div>';

            html += '<div class="pick-item-container" style="max-width:500px;margin:0 auto;padding:0 20px 20px;">';

            // Item Info Card
            html += '<div style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:16px;">';
            html += '<div style="font-weight:700;font-size:18px;color:#1e293b;margin-bottom:4px;">' + itemName + '</div>';
            html += '<div style="color:#64748b;font-size:14px;">Pick Qty: ' + remainingQty + ' of ' + pickQty + '</div>';
            if (isSerialized === true || isSerialized === 'T') {
                html += '<div style="margin-top:8px;"><span style="background:#8b5cf6;color:#fff;padding:2px 8px;border-radius:4px;font-size:12px;">Serialized</span></div>';
            }
            html += '</div>';

            // Hidden form data
            html += '<form id="pickForm" method="POST" action="' + getSuiteletUrl('process_pick') + '">';
            html += '<input type="hidden" name="task_id" value="' + taskId + '">';
            html += '<input type="hidden" name="batch_id" value="' + batchId + '">';
            html += '<input type="hidden" name="so_id" value="' + soId + '">';
            html += '<input type="hidden" name="item_id" value="' + itemId + '">';
            html += '<input type="hidden" name="location_id" value="' + locationId + '">';
            html += '<input type="hidden" name="location_name" value="' + locationName + '">';
            html += '<input type="hidden" name="is_serialized" value="' + (isSerialized === true || isSerialized === 'T' ? '1' : '0') + '">';
            html += '<input type="hidden" id="selectedSerials" name="selected_serials" value="">';

            // Quantity Section (for non-serialized)
            if (isSerialized !== true && isSerialized !== 'T') {
                html += '<div class="section" style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:16px;">';
                html += '<label style="display:block;font-weight:600;margin-bottom:8px;">Quantity to Pick</label>';
                html += '<div style="display:flex;gap:8px;align-items:center;">';
                html += '<button type="button" onclick="adjustQty(-1)" style="width:44px;height:44px;border:2px solid #e5e7eb;border-radius:8px;background:#fff;font-size:20px;cursor:pointer;">-</button>';
                html += '<input type="number" id="qtyInput" name="qty" value="' + remainingQty + '" min="1" max="' + remainingQty + '" style="flex:1;text-align:center;padding:12px;border:2px solid #e5e7eb;border-radius:8px;font-size:18px;font-weight:600;">';
                html += '<button type="button" onclick="adjustQty(1)" style="width:44px;height:44px;border:2px solid #e5e7eb;border-radius:8px;background:#fff;font-size:20px;cursor:pointer;">+</button>';
                html += '</div>';
                html += '</div>';
            }

            // Bin Section
            html += '<div class="section" style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:16px;">';
            html += '<label style="display:block;font-weight:600;margin-bottom:8px;">Source Bin</label>';
            html += '<div style="display:flex;gap:8px;">';
            html += '<input type="text" id="binInput" name="bin_id" placeholder="Scan or select bin..." style="flex:1;padding:12px;border:2px solid #e5e7eb;border-radius:8px;font-size:16px;" autocomplete="off">';
            html += '<button type="button" onclick="openBinScanner()" style="padding:12px 16px;background:#3b82f6;color:#fff;border:none;border-radius:8px;">📷</button>';
            html += '</div>';
            html += '<div id="binFeedback" style="margin-top:8px;font-size:14px;"></div>';

            // Recommended Bins
            html += '<div id="binRecommendations" style="margin-top:12px;"></div>';
            html += '</div>';

            // Serial Section (for serialized items)
            if (isSerialized === true || isSerialized === 'T') {
                html += '<div class="section" style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:16px;">';
                html += '<label style="display:block;font-weight:600;margin-bottom:8px;">Serial Numbers <span id="serialCount">(0/' + Math.round(remainingQty) + ' selected)</span></label>';
                html += '<div style="display:flex;gap:8px;margin-bottom:12px;">';
                html += '<input type="text" id="serialInput" placeholder="Scan serial number..." style="flex:1;padding:12px;border:2px solid #e5e7eb;border-radius:8px;font-size:16px;" autocomplete="off">';
                html += '<button type="button" onclick="openSerialScanner()" style="padding:12px 16px;background:#3b82f6;color:#fff;border:none;border-radius:8px;">📷</button>';
                html += '</div>';
                html += '<div id="serialFeedback" style="margin-top:8px;font-size:14px;"></div>';
                html += '<div id="selectedSerialsList" style="margin-top:12px;"></div>';
                html += '<div id="availableSerials" style="margin-top:12px;border-top:1px solid #e5e7eb;padding-top:12px;"></div>';
                html += '</div>';
            }

            // Submit Button
            html += '<button type="submit" id="submitBtn" class="btn btn-primary" style="width:100%;padding:16px;font-size:16px;font-weight:600;" disabled>Add to Cart</button>';

            html += '</form>';
            html += '</div>';

            // Universal Camera Scanner Modal
            html += getCameraScannerModal();

            // JavaScript
            html += '<script>';
            html += 'var itemId = "' + itemId + '";';
            html += 'var locationId = "' + locationId + '";';
            html += 'var maxQty = ' + remainingQty + ';';
            html += 'var isSerialized = ' + (isSerialized === true || isSerialized === 'T' ? 'true' : 'false') + ';';
            html += 'var selectedSerials = [];';
            html += 'var selectedBin = null;';

            // Universal scanner script
            html += getUniversalScannerScript();

            // Open bin scanner
            html += 'function openBinScanner() {';
            html += '  openLiveScanner("bin", function(code) {';
            html += '    document.getElementById("binInput").value = code;';
            html += '    validateBin(code);';
            html += '  });';
            html += '}';

            // Open serial scanner
            html += 'function openSerialScanner() {';
            html += '  openLiveScanner("serial", function(code) {';
            html += '    document.getElementById("serialInput").value = code;';
            html += '    validateSerial(code);';
            html += '  });';
            html += '}';

            // Quantity adjustment
            html += 'function adjustQty(delta) {';
            html += '  var input = document.getElementById("qtyInput");';
            html += '  var val = parseInt(input.value) + delta;';
            html += '  if (val >= 1 && val <= maxQty) input.value = val;';
            html += '  validateForm();';
            html += '}';

            // Load bins on page load
            html += 'function loadBins() {';
            html += '  fetch("' + getSuiteletUrl('get_bins_for_item') + '&item_id=" + itemId + "&location_id=" + locationId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(bins) {';
            html += '      var html = "<div style=\\"font-size:13px;color:#64748b;margin-bottom:8px;\\">Available Bins:</div>";';
            html += '      html += "<div style=\\"display:flex;flex-wrap:wrap;gap:8px;\\">";';
            html += '      bins.forEach(function(bin) {';
            html += '        var rec = bin.isRecommended ? " style=\\"border:2px solid #22c55e;\\"" : "";';
            html += '        html += "<button type=\\"button\\" onclick=\\"selectBin(" + bin.id + ", \\\'" + bin.name + "\\\', " + bin.qty + ")\\" class=\\"bin-btn\\"" + rec + " style=\\"padding:8px 12px;background:#f1f5f9;border:2px solid #e5e7eb;border-radius:8px;cursor:pointer;\\">";';
            html += '        html += bin.name + " <span style=\\"color:#64748b;\\">(" + bin.qty + ")</span>";';
            html += '        if (bin.isRecommended) html += " <span style=\\"color:#22c55e;\\">★</span>";';
            html += '        html += "</button>";';
            html += '      });';
            html += '      html += "</div>";';
            html += '      document.getElementById("binRecommendations").innerHTML = html;';
            html += '    });';
            html += '}';

            // Select bin
            html += 'function selectBin(binId, binName, qty) {';
            html += '  document.getElementById("binInput").value = binName;';
            html += '  selectedBin = {id: binId, name: binName, qty: qty};';
            html += '  document.getElementById("binFeedback").innerHTML = "<span style=\\"color:#22c55e;\\">✓ " + binName + " selected (" + qty + " available)</span>";';
            html += '  if (isSerialized) loadSerialsForBin(binId);';
            html += '  validateForm();';
            html += '}';

            // Handle bin scan
            html += 'document.getElementById("binInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") {';
            html += '    e.preventDefault();';
            html += '    validateBin(this.value);';
            html += '  }';
            html += '});';

            html += 'function validateBin(binName) {';
            html += '  fetch("' + getSuiteletUrl('validate_bin') + '&bin_name=" + encodeURIComponent(binName) + "&item_id=" + itemId + "&location_id=" + locationId)';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      if (data.success) {';
            html += '        selectBin(data.binId, data.binName, data.qty);';
            html += '      } else {';
            html += '        document.getElementById("binFeedback").innerHTML = "<span style=\\"color:#ef4444;\\">" + data.message + "</span>";';
            html += '      }';
            html += '    });';
            html += '}';

            // Serial handling
            if (isSerialized === true || isSerialized === 'T') {
                html += 'function loadSerialsForBin(binId) {';
                html += '  fetch("' + getSuiteletUrl('get_serials_for_item') + '&item_id=" + itemId + "&bin_id=" + binId + "&location_id=" + locationId)';
                html += '    .then(function(r) { return r.json(); })';
                html += '    .then(function(serials) {';
                html += '      var html = "<div style=\\"font-size:13px;color:#64748b;margin-bottom:8px;\\">Available Serials in " + selectedBin.name + ":</div>";';
                html += '      html += "<div style=\\"display:flex;flex-direction:column;gap:8px;max-height:200px;overflow-y:auto;\\">";';
                html += '      serials.forEach(function(s) {';
                html += '        var checked = selectedSerials.indexOf(s.serial) >= 0 ? "checked" : "";';
                html += '        html += "<label style=\\"display:flex;align-items:center;gap:8px;padding:8px;background:#f8fafc;border-radius:8px;cursor:pointer;\\">";';
                html += '        html += "<input type=\\"checkbox\\" " + checked + " onchange=\\"toggleSerial(\\\'" + s.serial + "\\\', \\\'" + s.binId + "\\\', this.checked)\\">";';
                html += '        html += "<span>" + s.serial + "</span>";';
                html += '        html += "</label>";';
                html += '      });';
                html += '      html += "</div>";';
                html += '      document.getElementById("availableSerials").innerHTML = html;';
                html += '    });';
                html += '}';

                html += 'function toggleSerial(serial, binId, checked) {';
                html += '  if (checked && selectedSerials.length < maxQty) {';
                html += '    selectedSerials.push(serial);';
                html += '  } else if (!checked) {';
                html += '    selectedSerials = selectedSerials.filter(function(s) { return s !== serial; });';
                html += '  }';
                html += '  updateSelectedSerials();';
                html += '  validateForm();';
                html += '}';

                html += 'function updateSelectedSerials() {';
                html += '  document.getElementById("selectedSerials").value = selectedSerials.join(",");';
                html += '  document.getElementById("serialCount").textContent = "(" + selectedSerials.length + "/" + maxQty + " selected)";';
                html += '  var html = "";';
                html += '  selectedSerials.forEach(function(s) {';
                html += '    html += "<span style=\\"display:inline-block;padding:4px 8px;background:#dcfce7;color:#166534;border-radius:4px;margin:2px;\\">" + s + " <span onclick=\\"removeSerial(\\\'" + s + "\\\')\\" style=\\"cursor:pointer;\\">×</span></span>";';
                html += '  });';
                html += '  document.getElementById("selectedSerialsList").innerHTML = html;';
                html += '}';

                html += 'function removeSerial(serial) {';
                html += '  selectedSerials = selectedSerials.filter(function(s) { return s !== serial; });';
                html += '  updateSelectedSerials();';
                html += '  validateForm();';
                html += '}';

                html += 'document.getElementById("serialInput").addEventListener("keypress", function(e) {';
                html += '  if (e.key === "Enter") {';
                html += '    e.preventDefault();';
                html += '    validateSerial(this.value);';
                html += '  }';
                html += '});';

                html += 'function validateSerial(serial) {';
                html += '  fetch("' + getSuiteletUrl('validate_serial') + '&serial=" + encodeURIComponent(serial) + "&item_id=" + itemId + "&location_id=" + locationId)';
                html += '    .then(function(r) { return r.json(); })';
                html += '    .then(function(data) {';
                html += '      if (data.success) {';
                html += '        if (selectedSerials.indexOf(serial) < 0 && selectedSerials.length < maxQty) {';
                html += '          selectedSerials.push(serial);';
                html += '          if (!selectedBin) selectBin(data.binId, data.binName, 1);';
                html += '          updateSelectedSerials();';
                html += '          validateForm();';
                html += '          document.getElementById("serialInput").value = "";';
                html += '          document.getElementById("serialFeedback").innerHTML = "<span style=\\"color:#22c55e;\\">✓ Added: " + serial + "</span>";';
                html += '        }';
                html += '      } else {';
                html += '        document.getElementById("serialFeedback").innerHTML = "<span style=\\"color:#ef4444;\\">" + data.message + "</span>";';
                html += '      }';
                html += '    });';
                html += '}';
            }

            // Form validation
            html += 'function validateForm() {';
            html += '  var valid = false;';
            html += '  if (isSerialized) {';
            html += '    valid = selectedSerials.length > 0 && selectedBin;';
            html += '  } else {';
            html += '    var qty = parseInt(document.getElementById("qtyInput").value);';
            html += '    valid = qty > 0 && qty <= maxQty && selectedBin;';
            html += '  }';
            html += '  document.getElementById("submitBtn").disabled = !valid;';
            html += '}';

            // Auto-load bins on page load
            html += 'document.addEventListener("DOMContentLoaded", loadBins);';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Get Universal Camera Scanner Modal HTML (like receiving)
         */
        function getCameraScannerModal() {
            var html = '<div class="camera-modal" id="cameraModal" style="display:none;">';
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
            html += '<button type="button" class="camera-btn-option" onclick="switchToGallery()">📁 Gallery</button>';
            html += '<button type="button" class="camera-btn-option active" onclick="switchToCamera()">📷 Camera</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // Styles for camera modal
            html += '<style>';
            html += '.camera-modal { position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(0,0,0,0.95); z-index:10000; display:flex; align-items:center; justify-content:center; }';
            html += '.camera-modal-content { width:100%; max-width:500px; background:#1e293b; border-radius:16px; overflow:hidden; margin:16px; }';
            html += '.camera-header { display:flex; justify-content:space-between; align-items:center; padding:16px; background:#0f172a; }';
            html += '.camera-title { color:#fff; font-weight:600; font-size:18px; }';
            html += '.camera-close { background:none; border:none; color:#94a3b8; font-size:28px; cursor:pointer; padding:0; line-height:1; }';
            html += '.camera-body { position:relative; background:#000; }';
            html += '.camera-body video { width:100%; display:block; }';
            html += '.camera-overlay { position:absolute; top:0; left:0; right:0; bottom:0; display:flex; align-items:center; justify-content:center; pointer-events:none; }';
            html += '.scan-region { width:70%; height:40%; border:3px solid #22c55e; border-radius:12px; box-shadow:0 0 0 9999px rgba(0,0,0,0.5); }';
            html += '.camera-feedback { position:absolute; bottom:16px; left:0; right:0; text-align:center; color:#fff; font-size:14px; padding:8px; background:rgba(0,0,0,0.7); }';
            html += '.camera-feedback.error { color:#ef4444; }';
            html += '.camera-feedback.success { color:#22c55e; }';
            html += '.camera-footer { display:flex; gap:8px; padding:16px; background:#0f172a; }';
            html += '.camera-btn-option { flex:1; padding:12px; background:#334155; color:#fff; border:none; border-radius:8px; font-size:14px; cursor:pointer; }';
            html += '.camera-btn-option.active { background:#3b82f6; }';
            html += '.input-with-camera { display:flex; gap:8px; }';
            html += '.input-with-camera input { flex:1; }';
            html += '.scan-camera-btn { padding:12px 16px; background:#3b82f6; color:#fff; border:none; border-radius:8px; cursor:pointer; font-size:16px; }';
            html += '.scan-camera-btn:active { background:#2563eb; }';
            html += '</style>';

            return html;
        }

        /**
         * Get Universal Scanner JavaScript (like receiving)
         */
        function getUniversalScannerScript() {
            var html = '';

            // Global scanner variables
            html += 'var cameraStream = null;';
            html += 'var scannerActive = false;';
            html += 'var currentScanType = "item";';
            html += 'var currentScanCallback = null;';

            // Open live scanner
            html += 'function openLiveScanner(type, callback) {';
            html += '  currentScanType = type || "item";';
            html += '  currentScanCallback = callback;';
            html += '  document.getElementById("cameraModal").style.display = "flex";';
            html += '  startCameraStream();';
            html += '}';

            // Close scanner
            html += 'function closeCameraScanner() {';
            html += '  document.getElementById("cameraModal").style.display = "none";';
            html += '  stopCameraStream();';
            html += '}';

            // Start camera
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

            // Stop camera
            html += 'function stopCameraStream() {';
            html += '  scannerActive = false;';
            html += '  if (cameraStream) {';
            html += '    cameraStream.getTracks().forEach(function(track) { track.stop(); });';
            html += '    cameraStream = null;';
            html += '  }';
            html += '  var video = document.getElementById("cameraVideo");';
            html += '  if (video) video.srcObject = null;';
            html += '}';

            // Scan video frame continuously
            html += 'function scanVideoFrame() {';
            html += '  if (!scannerActive) return;';
            html += '  var video = document.getElementById("cameraVideo");';
            html += '  var fb = document.getElementById("cameraFeedback");';
            html += '  if (video.readyState !== video.HAVE_ENOUGH_DATA) {';
            html += '    requestAnimationFrame(scanVideoFrame);';
            html += '    return;';
            html += '  }';
            html += '  if (typeof BarcodeDetector !== "undefined") {';
            html += '    var detector = new BarcodeDetector({formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"]});';
            html += '    detector.detect(video).then(function(barcodes) {';
            html += '      if (barcodes.length > 0) {';
            html += '        var code = barcodes[0].rawValue;';
            html += '        fb.textContent = "Found: " + code;';
            html += '        fb.className = "camera-feedback success";';
            html += '        closeCameraScanner();';
            html += '        if (currentScanCallback) currentScanCallback(code);';
            html += '      } else if (scannerActive) {';
            html += '        requestAnimationFrame(scanVideoFrame);';
            html += '      }';
            html += '    }).catch(function() {';
            html += '      if (scannerActive) requestAnimationFrame(scanVideoFrame);';
            html += '    });';
            html += '  } else {';
            html += '    fb.textContent = "Live scanning not supported. Use gallery.";';
            html += '    fb.className = "camera-feedback error";';
            html += '  }';
            html += '}';

            // Switch to gallery mode
            html += 'function switchToGallery() {';
            html += '  stopCameraStream();';
            html += '  var input = document.createElement("input");';
            html += '  input.type = "file";';
            html += '  input.accept = "image/*";';
            html += '  input.capture = "environment";';
            html += '  input.onchange = function() {';
            html += '    if (this.files && this.files[0]) {';
            html += '      processGalleryImage(this.files[0]);';
            html += '    }';
            html += '  };';
            html += '  input.click();';
            html += '}';

            // Switch back to camera
            html += 'function switchToCamera() {';
            html += '  startCameraStream();';
            html += '}';

            // Process gallery image
            html += 'function processGalleryImage(file) {';
            html += '  var fb = document.getElementById("cameraFeedback");';
            html += '  fb.textContent = "Scanning image...";';
            html += '  fb.className = "camera-feedback";';
            html += '  var reader = new FileReader();';
            html += '  reader.onload = function(e) {';
            html += '    var img = new Image();';
            html += '    img.onload = function() {';
            html += '      scanImageForBarcode(img);';
            html += '    };';
            html += '    img.src = e.target.result;';
            html += '  };';
            html += '  reader.readAsDataURL(file);';
            html += '}';

            // Scan image for barcode
            html += 'function scanImageForBarcode(img) {';
            html += '  var fb = document.getElementById("cameraFeedback");';
            html += '  if (typeof BarcodeDetector !== "undefined") {';
            html += '    var detector = new BarcodeDetector({formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"]});';
            html += '    detector.detect(img).then(function(barcodes) {';
            html += '      if (barcodes.length > 0) {';
            html += '        var code = barcodes[0].rawValue;';
            html += '        fb.textContent = "Found: " + code;';
            html += '        fb.className = "camera-feedback success";';
            html += '        setTimeout(function() {';
            html += '          closeCameraScanner();';
            html += '          if (currentScanCallback) currentScanCallback(code);';
            html += '        }, 500);';
            html += '      } else {';
            html += '        fb.textContent = "No barcode found. Try again.";';
            html += '        fb.className = "camera-feedback error";';
            html += '        fallbackQuaggaScan(img);';
            html += '      }';
            html += '    }).catch(function(err) {';
            html += '      console.error("Detect error:", err);';
            html += '      fallbackQuaggaScan(img);';
            html += '    });';
            html += '  } else {';
            html += '    fallbackQuaggaScan(img);';
            html += '  }';
            html += '}';

            // Fallback to Quagga.js
            html += 'function fallbackQuaggaScan(img) {';
            html += '  var fb = document.getElementById("cameraFeedback");';
            html += '  if (typeof Quagga === "undefined") {';
            html += '    var script = document.createElement("script");';
            html += '    script.src = "https://cdnjs.cloudflare.com/ajax/libs/quagga/0.12.1/quagga.min.js";';
            html += '    script.onload = function() { runQuaggaScan(img); };';
            html += '    script.onerror = function() {';
            html += '      fb.textContent = "Scanner not available. Type manually.";';
            html += '      fb.className = "camera-feedback error";';
            html += '    };';
            html += '    document.head.appendChild(script);';
            html += '  } else {';
            html += '    runQuaggaScan(img);';
            html += '  }';
            html += '}';

            // Run Quagga scan
            html += 'function runQuaggaScan(img) {';
            html += '  var fb = document.getElementById("cameraFeedback");';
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
            html += '      fb.textContent = "Found: " + code;';
            html += '      fb.className = "camera-feedback success";';
            html += '      setTimeout(function() {';
            html += '        closeCameraScanner();';
            html += '        if (currentScanCallback) currentScanCallback(code);';
            html += '      }, 500);';
            html += '    } else {';
            html += '      fb.textContent = "No barcode found. Try clearer image.";';
            html += '      fb.className = "camera-feedback error";';
            html += '    }';
            html += '  });';
            html += '}';

            // Direct file input scanning (for inline scan buttons)
            html += 'function processBarcodeFile(input, callback) {';
            html += '  if (!input.files || !input.files[0]) return;';
            html += '  var file = input.files[0];';
            html += '  currentScanCallback = callback;';
            html += '  var reader = new FileReader();';
            html += '  reader.onload = function(e) {';
            html += '    var img = new Image();';
            html += '    img.onload = function() {';
            html += '      scanImageDirect(img, callback);';
            html += '    };';
            html += '    img.src = e.target.result;';
            html += '  };';
            html += '  reader.readAsDataURL(file);';
            html += '  input.value = "";';
            html += '}';

            // Scan image directly without modal
            html += 'function scanImageDirect(img, callback) {';
            html += '  if (typeof BarcodeDetector !== "undefined") {';
            html += '    var detector = new BarcodeDetector({formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"]});';
            html += '    detector.detect(img).then(function(barcodes) {';
            html += '      if (barcodes.length > 0 && callback) {';
            html += '        callback(barcodes[0].rawValue);';
            html += '      }';
            html += '    });';
            html += '  }';
            html += '}';

            return html;
        }

        /**
         * Get Scanner Modal HTML (backward compatible wrapper)
         */
        function getScannerModal(type) {
            // Return empty - we use unified modal now
            return '';
        }

        /**
         * Get Scanner Script (backward compatible wrapper)
         */
        function getScannerScript(type, callback) {
            // Return basic open function that uses unified scanner
            var html = '';
            html += 'function open' + type.charAt(0).toUpperCase() + type.slice(1) + 'Scanner() {';
            html += '  openLiveScanner("' + type + '", ' + callback + ');';
            html += '}';
            return html;
        }

        /**
         * Get bins with available qty for an item
         */
        function getBinsForItemJson(response, params) {
            var itemId = params.item_id;
            var locationId = params.location_id;
            var bins = [];

            // Get outbound staging bin IDs to exclude
            var stagingBinIds = [];
            try {
                var stagingSearch = search.create({
                    type: 'bin',
                    filters: [
                        ['location', 'anyof', locationId],
                        'AND',
                        ['custrecord_type', 'anyof', '5'] // Outbound staging type
                    ],
                    columns: ['internalid']
                });
                stagingSearch.run().each(function(r) {
                    stagingBinIds.push(r.id);
                    return true;
                });
            } catch(e) {
                log.debug('Staging bins lookup', e.message);
            }

            try {
                // Use inventory balance search - same approach as inventory suitelet
                var filters = [
                    ['item', 'anyof', itemId],
                    'AND',
                    ['location', 'anyof', locationId],
                    'AND',
                    ['onhand', 'greaterthan', '0']
                ];

                // Exclude outbound staging bins
                if (stagingBinIds.length > 0) {
                    filters.push('AND');
                    filters.push(['binnumber', 'noneof', stagingBinIds]);
                }

                var invSearch = search.create({
                    type: 'inventorybalance',
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'binnumber'}),
                        search.createColumn({name: 'onhand'}),
                        search.createColumn({name: 'available'})
                    ]
                });

                invSearch.run().each(function(result) {
                    var binName = result.getText('binnumber') || '';
                    var binId = result.getValue('binnumber') || '';
                    // Use available if present, otherwise use onhand
                    var qtyOnHand = parseFloat(result.getValue('onhand')) || 0;
                    var qtyAvail = parseFloat(result.getValue('available')) || qtyOnHand;

                    // Add all bins with inventory (even if no bin ID for non-bin items)
                    if (qtyAvail > 0) {
                        bins.push({
                            id: binId || '0',
                            name: binName || 'Default',
                            qty: qtyAvail,
                            onHand: qtyOnHand,
                            isRecommended: bins.length === 0
                        });
                    }
                    return bins.length < 50;
                });

                log.debug('getBinsForItemJson', 'Found ' + bins.length + ' bins for item ' + itemId + ' at location ' + locationId);
            } catch(e) {
                log.error('getBinsForItemJson', e.message + ' - ' + e.stack);
            }

            response.write(JSON.stringify(bins));
        }

        /**
         * Get serial numbers for an item in a bin
         * Uses inventorybalance search (same as inventory report)
         */
        function getSerialsForItemJson(response, params) {
            var itemId = params.item_id;
            var binId = params.bin_id;
            var locationId = params.location_id;
            var serials = [];

            // Get outbound staging bin IDs to exclude
            var stagingBinIds = [];
            try {
                var stagingSearch = search.create({
                    type: 'bin',
                    filters: [
                        ['location', 'anyof', locationId],
                        'AND',
                        ['custrecord_type', 'anyof', '5'] // Outbound staging type
                    ],
                    columns: ['internalid']
                });
                stagingSearch.run().each(function(r) {
                    stagingBinIds.push(r.id);
                    return true;
                });
            } catch(e) {
                log.debug('Staging bins lookup for serials', e.message);
            }

            try {
                // Use inventorybalance with inventorynumber join (same as inventory on-hand report)
                var filters = [
                    ['item', 'anyof', itemId],
                    'AND',
                    ['location', 'anyof', locationId],
                    'AND',
                    ['onhand', 'greaterthan', 0],
                    'AND',
                    ['inventorynumber', 'noneof', '@NONE@']
                ];

                // Add bin filter if specified
                if (binId) {
                    filters.push('AND');
                    filters.push(['binnumber', 'anyof', binId]);
                } else if (stagingBinIds.length > 0) {
                    // Exclude outbound staging bins only if no specific bin requested
                    filters.push('AND');
                    filters.push(['binnumber', 'noneof', stagingBinIds]);
                }

                var serialSearch = search.create({
                    type: 'inventorybalance',
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'inventorynumber', join: 'inventorynumber'}),
                        search.createColumn({name: 'internalid', join: 'inventorynumber'}),
                        search.createColumn({name: 'binnumber'}),
                        search.createColumn({name: 'onhand'}),
                        search.createColumn({name: 'status'})
                    ]
                });

                serialSearch.run().each(function(result) {
                    var serialNum = result.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                    var serialId = result.getValue({name: 'internalid', join: 'inventorynumber'});
                    var resultBinId = result.getValue('binnumber');
                    var resultBinName = result.getText('binnumber');
                    var onhand = result.getValue('onhand');
                    var status = result.getText('status');

                    if (serialNum) {
                        serials.push({
                            serial: serialNum,
                            serialId: serialId,
                            binId: resultBinId,
                            binName: resultBinName,
                            qty: onhand,
                            status: status
                        });
                    }
                    return serials.length < 100;
                });

                log.debug('getSerialsForItemJson', 'Item: ' + itemId + ', Location: ' + locationId + ', Found: ' + serials.length + ' serials');
            } catch(e) {
                log.error('getSerialsForItemJson', e);
            }

            response.write(JSON.stringify(serials));
        }

        /**
         * Validate batch number for scanning
         */
        function validateBatchJson(response, params) {
            var batchNumber = params.batch_number;
            var locationId = params.location_id;

            try {
                var filters = [
                    ['custrecord_wpb_batch_number', 'is', batchNumber],
                    'AND',
                    ['custrecord_wpb_status', 'is', '103'] // Released
                ];
                if (locationId) {
                    filters.push('AND');
                    filters.push(['custrecord_wpb_location', 'anyof', locationId]);
                }

                var batchSearch = search.create({
                    type: 'customrecord_wms_pick_batch',
                    filters: filters,
                    columns: ['custrecord_wpb_batch_number']
                });

                var result = batchSearch.run().getRange({start: 0, end: 1});
                if (result.length > 0) {
                    response.write(JSON.stringify({
                        success: true,
                        batchId: result[0].id,
                        batchNumber: result[0].getValue('custrecord_wpb_batch_number')
                    }));
                } else {
                    response.write(JSON.stringify({
                        success: false,
                        message: 'Batch not found or not released'
                    }));
                }
            } catch(e) {
                log.error('validateBatchJson', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        /**
         * Validate SO number - find SO in pick tasks
         */
        function validateSOJson(response, params) {
            var soNumber = params.so_number;
            var locationId = params.location_id;

            try {
                // First find the SO by tranid
                var soFilters = [['tranid', 'is', soNumber], 'AND', ['mainline', 'is', 'T']];

                var soSearch = search.create({
                    type: search.Type.SALES_ORDER,
                    filters: soFilters,
                    columns: ['tranid', 'entity']
                });

                var soResult = soSearch.run().getRange({start: 0, end: 1});
                if (soResult.length === 0) {
                    // Try partial match
                    soFilters = [['tranid', 'contains', soNumber], 'AND', ['mainline', 'is', 'T']];
                    soSearch = search.create({
                        type: search.Type.SALES_ORDER,
                        filters: soFilters,
                        columns: ['tranid', 'entity']
                    });
                    soResult = soSearch.run().getRange({start: 0, end: 1});
                }

                if (soResult.length === 0) {
                    response.write(JSON.stringify({
                        success: false,
                        message: 'Sales Order not found: ' + soNumber
                    }));
                    return;
                }

                var soId = soResult[0].id;
                var soTranId = soResult[0].getValue('tranid');

                // Now find pick task for this SO
                var taskFilters = [
                    ['custrecord_wpt_sales_order', 'anyof', soId],
                    'AND',
                    ['custrecord_wpt_status', 'noneof', ['3', '5']] // Not Picked, Not Cancelled
                ];

                var taskSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: taskFilters,
                    columns: [
                        'custrecord_wpt_batch',
                        search.createColumn({name: 'custrecord_wpb_batch_number', join: 'custrecord_wpt_batch'})
                    ]
                });

                var taskResult = taskSearch.run().getRange({start: 0, end: 1});
                if (taskResult.length === 0) {
                    response.write(JSON.stringify({
                        success: false,
                        message: 'No active pick task found for SO: ' + soTranId
                    }));
                    return;
                }

                var batchId = taskResult[0].getValue('custrecord_wpt_batch');
                var batchNumber = taskResult[0].getValue({name: 'custrecord_wpb_batch_number', join: 'custrecord_wpt_batch'});

                response.write(JSON.stringify({
                    success: true,
                    soId: soId,
                    soNumber: soTranId,
                    batchId: batchId,
                    batchNumber: batchNumber || 'Batch#' + batchId
                }));

            } catch(e) {
                log.error('validateSOJson', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        /**
         * Validate bin for item
         */
        function validateBinJson(response, params) {
            var binName = params.bin_name;
            var itemId = params.item_id;
            var locationId = params.location_id;

            try {
                // Find bin by name
                var binSearch = search.create({
                    type: 'bin',
                    filters: [
                        ['binnumber', 'is', binName],
                        'AND',
                        ['location', 'anyof', locationId]
                    ],
                    columns: ['internalid', 'binnumber']
                });

                var binResult = binSearch.run().getRange({start: 0, end: 1});
                if (binResult.length === 0) {
                    response.write(JSON.stringify({success: false, message: 'Bin not found'}));
                    return;
                }

                var binId = binResult[0].id;

                // Check inventory
                var invSearch = search.create({
                    type: 'inventorybalance',
                    filters: [
                        ['item', 'anyof', itemId],
                        'AND',
                        ['binnumber', 'anyof', binId],
                        'AND',
                        ['quantityavailable', 'greaterthan', 0]
                    ],
                    columns: ['quantityavailable']
                });

                var invResult = invSearch.run().getRange({start: 0, end: 1});
                if (invResult.length === 0) {
                    response.write(JSON.stringify({success: false, message: 'No inventory in this bin'}));
                    return;
                }

                response.write(JSON.stringify({
                    success: true,
                    binId: binId,
                    binName: binName,
                    qty: parseFloat(invResult[0].getValue('quantityavailable')) || 0
                }));

            } catch(e) {
                log.error('validateBinJson', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        /**
         * Validate serial number
         */
        function validateSerialJson(response, params) {
            var serial = params.serial;
            var itemId = params.item_id;
            var locationId = params.location_id;

            try {
                var serialSearch = search.create({
                    type: 'inventorynumber',
                    filters: [
                        ['inventorynumber', 'is', serial],
                        'AND',
                        ['item', 'anyof', itemId],
                        'AND',
                        ['location', 'anyof', locationId],
                        'AND',
                        ['quantityavailable', 'greaterthan', 0]
                    ],
                    columns: ['inventorynumber', 'binnumber']
                });

                var result = serialSearch.run().getRange({start: 0, end: 1});
                if (result.length === 0) {
                    response.write(JSON.stringify({success: false, message: 'Serial not found or not available'}));
                    return;
                }

                response.write(JSON.stringify({
                    success: true,
                    serial: serial,
                    binId: result[0].getValue('binnumber'),
                    binName: result[0].getText('binnumber')
                }));

            } catch(e) {
                log.error('validateSerialJson', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        /**
         * Get available cartons - filtered by location
         */
        function getCartonsJson(response, params) {
            var cartons = [];
            var locationId = params.location_id;

            try {
                var filters = [['custrecord_wms_cart_status', 'is', '1']]; // Only Available cartons
                if (locationId) {
                    filters.push('AND');
                    filters.push(['custrecord_wms_cart_location', 'anyof', locationId]);
                }

                var cartonSearch = search.create({
                    type: 'customrecord_wms_carton',
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'created', sort: search.Sort.DESC}),
                        'name',
                        'custrecord_wms_cart_location'
                    ]
                });

                cartonSearch.run().each(function(result) {
                    cartons.push({
                        id: result.id,
                        name: result.getValue('name')
                    });
                    return cartons.length < 50;
                });
            } catch(e) {
                log.error('getCartonsJson', e);
            }

            response.write(JSON.stringify(cartons));
        }

        /**
         * Create new carton with location
         */
        function createCartonJson(request, response) {
            var params = request.parameters;
            var cartonName = params.carton_name;
            var locationId = params.location_id;

            try {
                // Check if carton with same name already exists
                var existingSearch = search.create({
                    type: 'customrecord_wms_carton',
                    filters: [['name', 'is', cartonName]],
                    columns: ['internalid', 'custrecord_wms_cart_status']
                });
                var existing = existingSearch.run().getRange({start: 0, end: 1});
                if (existing.length > 0) {
                    var cartonStatus = existing[0].getValue('custrecord_wms_cart_status');
                    // Status 1 = Available, Status 2 = Used
                    if (cartonStatus === '2' || cartonStatus === 2) {
                        response.write(JSON.stringify({
                            success: false,
                            message: 'Carton "' + cartonName + '" is already used. Please use a different carton.'
                        }));
                        return;
                    }
                    // Carton exists and is available
                    response.write(JSON.stringify({
                        success: true,
                        cartonId: existing[0].id,
                        cartonName: cartonName,
                        existed: true
                    }));
                    return;
                }

                // Create new carton
                var cartonRec = record.create({type: 'customrecord_wms_carton'});
                cartonRec.setValue('name', cartonName);
                cartonRec.setValue('custrecord_wms_cart_status', '1'); // New/Available
                if (locationId) {
                    cartonRec.setValue('custrecord_wms_cart_location', locationId);
                }
                var cartonId = cartonRec.save();

                response.write(JSON.stringify({
                    success: true,
                    cartonId: cartonId,
                    cartonName: cartonName,
                    existed: false
                }));
            } catch(e) {
                log.error('createCartonJson', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        /**
         * Save picked items to session for persistence
         */
        function savePickedItemsJson(request, response) {
            var params = request.parameters;
            var soId = params.so_id;
            var pickedItemsJson = params.picked_items;

            try {
                var pickedItems = JSON.parse(pickedItemsJson || '[]');
                // Use setSession for consistent cache key handling
                setSession('picked_items_' + soId, pickedItems);
                log.debug('savePickedItemsJson', 'Saved ' + pickedItems.length + ' items for SO: ' + soId);
                response.write(JSON.stringify({success: true}));
            } catch(e) {
                log.error('savePickedItemsJson', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        /**
         * Get picked items from session
         */
        function getPickedItemsJson(response, params) {
            var soId = params.so_id;

            try {
                // Use getSession for consistent cache key handling
                var pickedItems = getSession('picked_items_' + soId) || [];
                log.debug('getPickedItemsJson', 'Retrieved ' + pickedItems.length + ' items for SO: ' + soId);
                response.write(JSON.stringify(pickedItems));
            } catch(e) {
                log.error('getPickedItemsJson', e);
                response.write(JSON.stringify([]));
            }
        }

        /**
         * Render Select Carton Page
         */
        function renderSelectCartonPage(response, params) {
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;
            var batchId = params.batch_id;
            var soId = params.so_id;
            var taskId = params.task_id;
            var pickedData = params.picked_data; // JSON string of picked items

            var html = getHeader('Select Carton', true);

            html += '<div style="padding:12px 16px;">';
            html += '<a href="' + getSuiteletUrl('pick_order', {batch_id: batchId, so_id: soId, location_id: locationId, location_name: locationName}) + '" style="color:#3b82f6;">← Back to Order</a>';
            html += '</div>';

            html += '<div class="carton-container" style="max-width:500px;margin:0 auto;padding:0 20px 20px;">';

            // Title
            html += '<div style="text-align:center;margin-bottom:24px;">';
            html += '<h1 style="font-size:24px;font-weight:700;color:#1e293b;margin:0 0 8px 0;">Select Carton</h1>';
            html += '<p style="color:#64748b;margin:0;">Add picked items to a carton</p>';
            html += '</div>';

            // Scan Carton
            html += '<div style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:16px;">';
            html += '<label style="display:block;font-weight:600;margin-bottom:8px;">Scan or Create Carton</label>';
            html += '<div style="display:flex;gap:8px;">';
            html += '<input type="text" id="newCartonInput" placeholder="Scan or type carton name..." style="flex:1;padding:12px;border:2px solid #e5e7eb;border-radius:8px;font-size:16px;" autocomplete="off">';
            html += '<button type="button" onclick="openCartonScanner()" style="padding:12px 16px;background:#3b82f6;color:#fff;border:none;border-radius:8px;">📷</button>';
            html += '<button type="button" onclick="createNewCarton()" style="padding:12px 16px;background:#22c55e;color:#fff;border:none;border-radius:8px;">+</button>';
            html += '</div>';
            html += '<div id="cartonFeedback" style="margin-top:8px;font-size:14px;"></div>';
            html += '</div>';

            // OR Divider
            html += '<div style="text-align:center;margin:20px 0;color:#94a3b8;font-size:14px;">— OR select existing carton —</div>';

            // Available Cartons
            html += '<div id="cartonList" style="display:flex;flex-direction:column;gap:12px;">';
            html += '<div style="text-align:center;color:#64748b;">Loading cartons...</div>';
            html += '</div>';

            html += '</div>';

            // Hidden form
            html += '<form id="cartonForm" method="POST" action="' + getSuiteletUrl('process_carton') + '">';
            html += '<input type="hidden" name="batch_id" value="' + batchId + '">';
            html += '<input type="hidden" name="so_id" value="' + soId + '">';
            html += '<input type="hidden" name="task_id" value="' + taskId + '">';
            html += '<input type="hidden" name="location_id" value="' + locationId + '">';
            html += '<input type="hidden" name="location_name" value="' + locationName + '">';
            html += '<input type="hidden" name="picked_data" value="' + (pickedData || '').replace(/"/g, '&quot;') + '">';
            html += '<input type="hidden" id="selectedCartonId" name="carton_id" value="">';
            html += '</form>';

            // Universal Camera Scanner Modal
            html += getCameraScannerModal();

            // JavaScript
            html += '<script>';

            // Universal scanner script
            html += getUniversalScannerScript();

            // Open carton scanner
            html += 'function openCartonScanner() {';
            html += '  openLiveScanner("carton", function(code) {';
            html += '    document.getElementById("newCartonInput").value = code;';
            html += '    document.getElementById("cartonFeedback").innerHTML = "<span style=\\"color:#3b82f6;\\">Scanned: " + code + "</span>";';
            html += '  });';
            html += '}';

            // Enter key handler for carton input
            html += 'document.getElementById("newCartonInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); createNewCarton(); }';
            html += '});';

            html += 'function loadCartons() {';
            html += '  fetch("' + getSuiteletUrl('get_cartons') + '")';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(cartons) {';
            html += '      var html = "";';
            html += '      if (cartons.length === 0) {';
            html += '        html = "<div style=\\"text-align:center;padding:20px;color:#64748b;\\">No available cartons</div>";';
            html += '      } else {';
            html += '        cartons.forEach(function(c) {';
            html += '          html += "<button type=\\"button\\" onclick=\\"selectCarton(\\\'" + c.id + "\\\', \\\'" + c.name + "\\\')\\" style=\\"display:flex;justify-content:space-between;align-items:center;width:100%;padding:16px;background:#fff;border:2px solid #e5e7eb;border-radius:12px;cursor:pointer;text-align:left;\\">";';
            html += '          html += "<span style=\\"font-weight:600;\\">" + c.name + "</span>";';
            html += '          html += "<span style=\\"color:#3b82f6;\\">→</span>";';
            html += '          html += "</button>";';
            html += '        });';
            html += '      }';
            html += '      document.getElementById("cartonList").innerHTML = html;';
            html += '    });';
            html += '}';

            html += 'function createNewCarton() {';
            html += '  var name = document.getElementById("newCartonInput").value.trim();';
            html += '  if (!name) { alert("Enter carton name"); return; }';
            html += '  fetch("' + getSuiteletUrl('create_carton') + '&carton_name=" + encodeURIComponent(name), {method: "POST"})';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      if (data.success) {';
            html += '        selectCarton(data.cartonId, data.cartonName);';
            html += '      } else {';
            html += '        document.getElementById("cartonFeedback").innerHTML = "<span style=\\"color:#ef4444;\\">" + data.message + "</span>";';
            html += '      }';
            html += '    });';
            html += '}';

            html += 'function selectCarton(cartonId, cartonName) {';
            html += '  document.getElementById("selectedCartonId").value = cartonId;';
            html += '  document.getElementById("cartonForm").submit();';
            html += '}';

            html += 'document.addEventListener("DOMContentLoaded", loadCartons);';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Render Create IF Page - Select outbound staging bin
         */
        function renderCreateIFPage(response, params) {
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;
            var batchId = params.batch_id;
            var soId = params.so_id;
            var cartonId = params.carton_id;

            // Get outbound staging bins (type = 5)
            var stagingBins = [];
            try {
                var binSearch = search.create({
                    type: 'bin',
                    filters: [
                        ['location', 'anyof', locationId],
                        'AND',
                        ['custrecord_type', 'anyof', '5'], // Outbound staging
                        'AND',
                        ['inactive', 'is', 'F']
                    ],
                    columns: ['binnumber']
                });

                binSearch.run().each(function(result) {
                    stagingBins.push({
                        id: result.id,
                        name: result.getValue('binnumber')
                    });
                    return stagingBins.length < 50;
                });
            } catch(e) {
                log.error('Get staging bins', e);
            }

            var html = getHeader('Create Fulfillment', true);

            html += '<div style="padding:12px 16px;">';
            html += '<a href="' + getSuiteletUrl('pick_order', {batch_id: batchId, so_id: soId, location_id: locationId, location_name: locationName}) + '" style="color:#3b82f6;">← Back to Order</a>';
            html += '</div>';

            html += '<div class="if-container" style="max-width:500px;margin:0 auto;padding:0 20px 20px;">';

            // Title
            html += '<div style="text-align:center;margin-bottom:24px;">';
            html += '<h1 style="font-size:24px;font-weight:700;color:#1e293b;margin:0 0 8px 0;">Create Item Fulfillment</h1>';
            html += '<p style="color:#64748b;margin:0;">Select outbound staging bin</p>';
            html += '</div>';

            // Scan Bin
            html += '<div style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:16px;">';
            html += '<label style="display:block;font-weight:600;margin-bottom:8px;">Outbound Staging Bin</label>';
            html += '<div style="display:flex;gap:8px;">';
            html += '<input type="text" id="stagingBinInput" placeholder="Scan or select staging bin..." style="flex:1;padding:12px;border:2px solid #e5e7eb;border-radius:8px;font-size:16px;" autocomplete="off">';
            html += '<button type="button" onclick="openStagingBinScanner()" style="padding:12px 16px;background:#3b82f6;color:#fff;border:none;border-radius:8px;">📷</button>';
            html += '</div>';
            html += '<div id="stagingBinFeedback" style="margin-top:8px;font-size:14px;"></div>';
            html += '</div>';

            // Available Staging Bins
            html += '<div style="margin-bottom:20px;">';
            html += '<div style="font-size:13px;color:#64748b;margin-bottom:8px;">Available Staging Bins:</div>';
            html += '<div style="display:flex;flex-wrap:wrap;gap:8px;">';
            stagingBins.forEach(function(bin) {
                html += '<button type="button" onclick="selectStagingBin(\'' + bin.id + '\', \'' + bin.name + '\')" style="padding:10px 16px;background:#f1f5f9;border:2px solid #e5e7eb;border-radius:8px;cursor:pointer;">' + bin.name + '</button>';
            });
            if (stagingBins.length === 0) {
                html += '<div style="color:#ef4444;">No outbound staging bins found</div>';
            }
            html += '</div>';
            html += '</div>';

            // Create IF Button
            html += '<form id="ifForm" method="POST" action="' + getSuiteletUrl('process_if') + '">';
            html += '<input type="hidden" name="batch_id" value="' + batchId + '">';
            html += '<input type="hidden" name="so_id" value="' + soId + '">';
            html += '<input type="hidden" name="carton_id" value="' + cartonId + '">';
            html += '<input type="hidden" name="location_id" value="' + locationId + '">';
            html += '<input type="hidden" name="location_name" value="' + locationName + '">';
            html += '<input type="hidden" id="stagingBinId" name="staging_bin_id" value="">';
            html += '<button type="submit" id="createIfBtn" class="btn btn-primary" style="width:100%;padding:16px;font-size:16px;font-weight:600;" disabled>Create Fulfillment</button>';
            html += '</form>';

            html += '</div>';

            // Universal Camera Scanner Modal
            html += getCameraScannerModal();

            // JavaScript
            html += '<script>';

            // Universal scanner script
            html += getUniversalScannerScript();

            html += 'var selectedStagingBin = null;';
            html += 'var stagingBins = ' + JSON.stringify(stagingBins) + ';';

            // Open staging bin scanner
            html += 'function openStagingBinScanner() {';
            html += '  openLiveScanner("stagingBin", function(code) {';
            html += '    document.getElementById("stagingBinInput").value = code;';
            html += '    validateStagingBin(code);';
            html += '  });';
            html += '}';

            html += 'function selectStagingBin(binId, binName) {';
            html += '  selectedStagingBin = {id: binId, name: binName};';
            html += '  document.getElementById("stagingBinInput").value = binName;';
            html += '  document.getElementById("stagingBinId").value = binId;';
            html += '  document.getElementById("stagingBinFeedback").innerHTML = "<span style=\\"color:#22c55e;\\">✓ " + binName + " selected</span>";';
            html += '  document.getElementById("createIfBtn").disabled = false;';
            html += '}';

            html += 'function validateStagingBin(binName) {';
            html += '  var found = stagingBins.find(function(b) { return b.name.toLowerCase() === binName.toLowerCase(); });';
            html += '  if (found) {';
            html += '    selectStagingBin(found.id, found.name);';
            html += '  } else {';
            html += '    document.getElementById("stagingBinFeedback").innerHTML = "<span style=\\"color:#ef4444;\\">Invalid staging bin: " + binName + "</span>";';
            html += '  }';
            html += '}';

            html += 'document.getElementById("stagingBinInput").addEventListener("keypress", function(e) {';
            html += '  if (e.key === "Enter") { e.preventDefault(); validateStagingBin(this.value); }';
            html += '});';

            // Auto-focus on input
            html += 'document.getElementById("stagingBinInput").focus();';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Process pick item - store in session for later IF creation
         */
        function processPickItem(request, response) {
            var params = request.parameters;
            var taskId = params.task_id;
            var batchId = params.batch_id;
            var soId = params.so_id;
            var itemId = params.item_id;
            var itemName = params.item_name || '';
            var itemDescription = params.item_description || '';
            var binId = params.bin_id;
            var qty = parseFloat(params.qty) || 0;
            var isSerialized = params.is_serialized === '1';
            var selectedSerials = params.selected_serials || '';
            var locationId = params.location_id;
            var locationName = params.location_name;

            if (isSerialized) {
                qty = selectedSerials ? selectedSerials.split(',').length : 0;
            }

            // Store picked data in session
            var pickedItems = getSession('picked_items_' + soId) || [];
            pickedItems.push({
                taskId: taskId,
                itemId: itemId,
                itemName: itemName,
                description: itemDescription,
                binId: binId,
                qty: qty,
                serials: selectedSerials ? selectedSerials.split(',') : []
            });
            setSession('picked_items_' + soId, pickedItems);

            // Redirect to carton selection
            response.write('<script>window.location.href="' + getSuiteletUrl('select_carton', {
                batch_id: batchId,
                so_id: soId,
                task_id: taskId,
                location_id: locationId,
                location_name: locationName
            }) + '";</script>');
        }

        /**
         * Process carton selection
         */
        function processCartonSelection(request, response) {
            var params = request.parameters;
            var batchId = params.batch_id;
            var soId = params.so_id;
            var cartonId = params.carton_id;
            var locationId = params.location_id;
            var locationName = params.location_name;

            // Store carton in session
            setSession('carton_' + soId, cartonId);

            // Redirect to Create IF page
            response.write('<script>window.location.href="' + getSuiteletUrl('create_if', {
                batch_id: batchId,
                so_id: soId,
                carton_id: cartonId,
                location_id: locationId,
                location_name: locationName
            }) + '";</script>');
        }

        /**
         * Process IF Creation - Trigger Map/Reduce for bin transfer and IF
         */
        function processCreateIF(request, response) {
            var params = request.parameters;
            var batchId = params.batch_id;
            var soId = params.so_id;
            var cartonId = params.carton_id;
            var stagingBinId = params.staging_bin_id;
            var locationId = params.location_id;
            var locationName = params.location_name;

            try {
                // Get picked items from session
                var pickedItems = getSession('picked_items_' + soId) || [];

                if (pickedItems.length === 0) {
                    response.write('<script>alert("No picked items found");history.back();</script>');
                    return;
                }

                // Collect unique cartons from picked items
                var cartonMap = {};
                pickedItems.forEach(function(item) {
                    if (item.cartonId && !cartonMap[item.cartonId]) {
                        cartonMap[item.cartonId] = {
                            id: item.cartonId,
                            name: item.cartonName
                        };
                    }
                });
                var cartons = Object.keys(cartonMap).map(function(id) { return cartonMap[id]; });

                // Prepare data for Map/Reduce
                var mrData = {
                    soId: soId,
                    batchId: batchId,
                    cartons: cartons,
                    stagingBinId: stagingBinId,
                    locationId: locationId,
                    pickedItems: pickedItems,
                    pickerId: runtime.getCurrentUser().id
                };

                // Create Map/Reduce task
                var mrTask = task.create({
                    taskType: task.TaskType.MAP_REDUCE,
                    scriptId: 'customscript_wms_picking_fulfillment_mr',
                    deploymentId: 'customdeploy_wms_picking_fulfillment_mr',
                    params: {
                        'custscript_wms_pick_fulfillment_data': JSON.stringify(mrData)
                    }
                });

                var taskId = mrTask.submit();
                log.audit('M/R Task Submitted', 'Task ID: ' + taskId + ', SO: ' + soId);

                // Clear session
                clearSession('picked_items_' + soId);
                clearSession('carton_' + soId);

                // Redirect to processing page
                response.write('<script>window.location.href="' + getSuiteletUrl('fulfillment_processing', {
                    task_id: taskId,
                    batch_id: batchId,
                    so_id: soId,
                    location_id: locationId,
                    location_name: locationName
                }) + '";</script>');

            } catch(e) {
                log.error('processCreateIF Error', e);
                response.write('<script>alert("Error: ' + e.message.replace(/'/g, "\\'") + '");history.back();</script>');
            }
        }

        /**
         * Process IF Creation from Summary (pick_order page)
         * This handles the JSON data submitted from the summary panel
         */
        function processCreateIFFromSummary(request, response) {
            try {
                var pickDataJson = request.parameters.pick_data;
                if (!pickDataJson) {
                    response.write('<script>alert("No pick data received");history.back();</script>');
                    return;
                }

                var data = JSON.parse(pickDataJson);
                var soId = data.soId;
                var batchId = data.batchId;
                var locationId = data.locationId;
                var stagingBinId = data.stagingBinId;
                var pickedItems = data.pickedItems || [];

                log.debug('processCreateIFFromSummary', 'SO: ' + soId + ', Items: ' + pickedItems.length);

                if (pickedItems.length === 0) {
                    response.write('<script>alert("No picked items found");history.back();</script>');
                    return;
                }

                // Get location name
                var locationName = '';
                try {
                    var locLookup = search.lookupFields({
                        type: search.Type.LOCATION,
                        id: locationId,
                        columns: ['name']
                    });
                    locationName = locLookup.name || '';
                } catch(e) {}

                // Collect unique cartons from picked items
                var cartonMap = {};
                pickedItems.forEach(function(item) {
                    if (item.cartonId && !cartonMap[item.cartonId]) {
                        cartonMap[item.cartonId] = {
                            id: item.cartonId,
                            name: item.cartonName
                        };
                    }
                });
                var cartons = Object.keys(cartonMap).map(function(id) { return cartonMap[id]; });

                // Prepare data for Map/Reduce
                var mrData = {
                    soId: soId,
                    batchId: batchId,
                    cartons: cartons,
                    stagingBinId: stagingBinId,
                    locationId: locationId,
                    pickedItems: pickedItems,
                    pickerId: runtime.getCurrentUser().id
                };

                // Create Map/Reduce task
                var mrTask = task.create({
                    taskType: task.TaskType.MAP_REDUCE,
                    scriptId: 'customscript_wms_picking_fulfillment_mr',
                    deploymentId: 'customdeploy_wms_picking_fulfillment_mr',
                    params: {
                        'custscript_wms_pick_fulfillment_data': JSON.stringify(mrData)
                    }
                });

                var taskId = mrTask.submit();
                log.audit('M/R Task Submitted (Summary)', 'Task ID: ' + taskId + ', SO: ' + soId);

                // Clear session
                clearSession('picked_items_' + soId);
                clearSession('carton_' + soId);

                // Redirect to processing page
                response.write('<script>window.location.href="' + getSuiteletUrl('fulfillment_processing', {
                    task_id: taskId,
                    batch_id: batchId,
                    so_id: soId,
                    location_id: locationId,
                    location_name: locationName
                }) + '";</script>');

            } catch(e) {
                log.error('processCreateIFFromSummary Error', e);
                response.write('<script>alert("Error: ' + e.message.replace(/'/g, "\\'") + '");history.back();</script>');
            }
        }

        /**
         * Render Fulfillment Processing Page - Shows M/R task status
         */
        function renderFulfillmentProcessingPage(response, params) {
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;
            var taskId = params.task_id;
            var batchId = params.batch_id;
            var soId = params.so_id;

            var html = getHeader('Processing Fulfillment', true);

            html += '<div class="processing-container" style="max-width:500px;margin:50px auto;padding:20px;text-align:center;">';

            // Loading animation
            html += '<div class="loading-spinner" style="margin-bottom:24px;">';
            html += '<div style="width:60px;height:60px;border:4px solid #e5e7eb;border-top-color:#3b82f6;border-radius:50%;animation:spin 1s linear infinite;margin:0 auto;"></div>';
            html += '</div>';

            html += '<h1 style="font-size:24px;font-weight:700;color:#1e293b;margin:0 0 8px 0;">Creating Fulfillment</h1>';
            html += '<p id="statusText" style="color:#64748b;margin:0 0 24px 0;">Processing bin transfer and item fulfillment...</p>';

            // Progress indicator
            html += '<div id="progressContainer" style="background:#f1f5f9;border-radius:8px;padding:16px;margin-bottom:24px;">';
            html += '<div id="progressSteps">';
            html += '<div class="step" id="step1"><span class="step-icon">⏳</span> Creating Bin Transfer</div>';
            html += '<div class="step" id="step2"><span class="step-icon">⏳</span> Creating Item Fulfillment</div>';
            html += '<div class="step" id="step3"><span class="step-icon">⏳</span> Updating Pick Tasks</div>';
            html += '<div class="step" id="step4"><span class="step-icon">⏳</span> Sending Notifications</div>';
            html += '</div>';
            html += '</div>';

            // Hidden success/error content
            html += '<div id="successContent" style="display:none;">';
            html += '<div style="font-size:48px;margin-bottom:16px;">✅</div>';
            html += '<h2 style="color:#22c55e;margin:0 0 8px 0;">Fulfillment Created!</h2>';
            html += '<p id="successMessage" style="color:#64748b;margin:0 0 24px 0;"></p>';
            html += '<a href="' + getSuiteletUrl('picking', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn btn-primary" style="display:inline-block;padding:12px 24px;background:#3b82f6;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;">Continue Picking</a>';
            html += '</div>';

            html += '<div id="errorContent" style="display:none;">';
            html += '<div style="font-size:48px;margin-bottom:16px;">❌</div>';
            html += '<h2 style="color:#ef4444;margin:0 0 8px 0;">Error Occurred</h2>';
            html += '<p id="errorMessage" style="color:#64748b;margin:0 0 24px 0;"></p>';
            html += '<a href="' + getSuiteletUrl('picking', {batch_id: batchId, so_id: soId, location_id: locationId, location_name: locationName}) + '" class="btn btn-secondary" style="display:inline-block;padding:12px 24px;background:#f1f5f9;color:#475569;border-radius:8px;text-decoration:none;font-weight:600;margin-right:8px;">Try Again</a>';
            html += '<a href="' + getSuiteletUrl('picking', {batch_id: batchId, location_id: locationId, location_name: locationName}) + '" class="btn btn-primary" style="display:inline-block;padding:12px 24px;background:#3b82f6;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;">Back to Batch</a>';
            html += '</div>';

            html += '</div>';

            // Styles
            html += '<style>';
            html += '@keyframes spin { to { transform: rotate(360deg); } }';
            html += '.step { padding:8px 0; text-align:left; color:#64748b; }';
            html += '.step-icon { margin-right:8px; }';
            html += '.step.complete { color:#22c55e; }';
            html += '.step.complete .step-icon:before { content: "✓"; }';
            html += '.step.error { color:#ef4444; }';
            html += '</style>';

            // JavaScript to poll status
            html += '<script>';
            html += 'var taskId = "' + taskId + '";';
            html += 'var checkCount = 0;';
            html += 'var maxChecks = 60;'; // 5 minutes max

            html += 'function checkStatus() {';
            html += '  checkCount++;';
            html += '  if (checkCount > maxChecks) {';
            html += '    showError("Task timed out. Please check the batch for status.");';
            html += '    return;';
            html += '  }';
            html += '  fetch("' + getSuiteletUrl('check_fulfillment_status') + '&task_id=" + taskId + "&so_id=' + soId + '")';
            html += '    .then(function(r) { return r.json(); })';
            html += '    .then(function(data) {';
            html += '      if (data.status === "COMPLETE" || data.status === "FAILED") {';
            html += '        if (data.success && data.ifId) {';
            html += '          showSuccess(data);';
            html += '        } else {';
            html += '          showError(data);';
            html += '        }';
            html += '      } else {';
            html += '        updateProgress(data.status);';
            html += '        setTimeout(checkStatus, 5000);'; // Check every 5 seconds
            html += '      }';
            html += '    })';
            html += '    .catch(function(e) {';
            html += '      console.error(e);';
            html += '      setTimeout(checkStatus, 5000);';
            html += '    });';
            html += '}';

            html += 'function updateProgress(status) {';
            html += '  var text = "Processing...";';
            html += '  if (status === "PENDING") text = "Waiting to start...";';
            html += '  else if (status === "PROCESSING") text = "Creating fulfillment records...";';
            html += '  document.getElementById("statusText").textContent = text;';
            html += '}';

            html += 'function showSuccess(data) {';
            html += '  document.querySelector(".loading-spinner").style.display = "none";';
            html += '  document.getElementById("statusText").style.display = "none";';
            html += '  document.getElementById("progressContainer").style.display = "none";';
            html += '  document.getElementById("successContent").style.display = "block";';
            html += '  var msgHtml = "Item Fulfillment created successfully.";';
            html += '  if (data.ifId) {';
            html += '    var ifUrl = "/app/accounting/transactions/itemship.nl?id=" + data.ifId;';
            html += '    msgHtml = "Item Fulfillment <a href=\\"" + ifUrl + "\\" target=\\"_blank\\" style=\\"color:#3b82f6;font-weight:600;\\">#" + data.ifId + "</a> created successfully.";';
            html += '  }';
            html += '  document.getElementById("successMessage").innerHTML = msgHtml;';
            html += '}';

            html += 'function showError(errData) {';
            html += '  document.querySelector(".loading-spinner").style.display = "none";';
            html += '  document.getElementById("statusText").style.display = "none";';
            html += '  document.getElementById("progressContainer").style.display = "none";';
            html += '  document.getElementById("errorContent").style.display = "block";';
            html += '  var errMsg = typeof errData === "string" ? errData : (errData.error || errData.message || "Unknown error");';
            html += '  document.getElementById("errorMessage").textContent = errMsg;';
            html += '}';

            html += 'setTimeout(checkStatus, 3000);'; // Start checking after 3 seconds
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Check Fulfillment M/R Task Status
         */
        function checkFulfillmentStatus(response, params) {
            var taskId = params.task_id;
            var soId = params.so_id;

            try {
                var taskStatus = task.checkStatus({
                    taskId: taskId
                });

                var result = {
                    status: taskStatus.status,
                    percentComplete: taskStatus.getPercentageCompleted ? taskStatus.getPercentageCompleted() : 0
                };

                // If complete, get result from cache
                if (taskStatus.status === 'COMPLETE' || taskStatus.status === 'FAILED') {
                    try {
                        var resultCache = cache.getCache({
                            name: 'WMS_FULFILLMENT_RESULT',
                            scope: cache.Scope.PUBLIC
                        });
                        var cachedResult = resultCache.get({key: 'result_' + soId});
                        if (cachedResult) {
                            var parsed = JSON.parse(cachedResult);
                            result.success = parsed.success;
                            result.ifId = parsed.ifId;
                            result.binTransferId = parsed.binTransferId;
                            result.errors = parsed.errors;
                            if (parsed.errors && parsed.errors.length > 0) {
                                result.error = parsed.errors.join('; ');
                            }
                        } else {
                            result.success = (taskStatus.status === 'COMPLETE');
                        }
                    } catch(cacheErr) {
                        log.error('Cache read error', cacheErr.message);
                        result.success = (taskStatus.status === 'COMPLETE');
                    }
                }

                response.write(JSON.stringify(result));

            } catch(e) {
                log.error('checkFulfillmentStatus Error', e);
                response.write(JSON.stringify({
                    status: 'ERROR',
                    error: e.message
                }));
            }
        }


        /**
         * Render View Batch Page - Show pick task details
         */
        function renderViewBatchPage(response, params) {
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;
            var batchId = params.batch_id;

            var batch = record.load({type: 'customrecord_wms_pick_batch', id: batchId});
            var batchNumber = batch.getValue('custrecord_wpb_batch_number');

            var html = getHeader('Batch Details', true);

            html += '<div style="padding:12px 16px;">';
            html += '<a href="' + getSuiteletUrl('batch_list', {location_id: locationId, location_name: locationName}) + '" style="color:#3b82f6;">← Back to Batches</a>';
            html += '</div>';

            html += '<div style="max-width:700px;margin:0 auto;padding:0 20px 20px;">';

            // Batch Header
            html += '<div style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:16px;">';
            html += '<h1 style="font-size:20px;font-weight:700;color:#1e293b;margin:0 0 8px 0;">' + batchNumber + '</h1>';
            html += '<div style="color:#64748b;">Status: ' + getBatchStatusText(batch.getValue('custrecord_wpb_status')) + '</div>';
            html += '</div>';

            // Get pick tasks grouped by SO and item
            var soMap = {};
            var totalTasks = 0;
            var completedTasks = 0;
            var totalPickQty = 0;
            var totalPickedQty = 0;
            var processedTaskIds = {}; // Track unique task IDs

            var taskSearch = search.create({
                type: 'customrecord_wms_pick_task',
                filters: [['custrecord_wpt_batch', 'anyof', batchId]],
                columns: [
                    'internalid',
                    'custrecord_wpt_item',
                    'custrecord_wpt_pick_qty',
                    'custrecord_wpt_picked_qty',
                    'custrecord_wpt_status',
                    'custrecord_wpt_customer',
                    'custrecord_wpt_sales_order',
                    'custrecord_wpt_if_list',
                    search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'})
                ]
            });

            var ifIds = []; // Collect all IF IDs to lookup tranid later

            taskSearch.run().each(function(result) {
                var taskId = result.getValue('internalid');

                // Skip if already processed (duplicate row from multi-select field)
                if (processedTaskIds[taskId]) {
                    return true;
                }
                processedTaskIds[taskId] = true;

                var soId = result.getValue('custrecord_wpt_sales_order');
                var soNumber = result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'});
                var itemId = result.getValue('custrecord_wpt_item');
                var itemName = result.getText('custrecord_wpt_item');
                var pickQty = parseFloat(result.getValue('custrecord_wpt_pick_qty')) || 0;
                var pickedQty = parseFloat(result.getValue('custrecord_wpt_picked_qty')) || 0;
                var status = result.getValue('custrecord_wpt_status');
                var ifList = result.getValue('custrecord_wpt_if_list');

                totalTasks++;
                if (status === '3') completedTasks++;
                totalPickQty += pickQty;
                totalPickedQty += pickedQty;

                if (!soMap[soId]) {
                    soMap[soId] = {
                        soNumber: soNumber,
                        customer: result.getText('custrecord_wpt_customer'),
                        items: {},
                        taskCount: 0,
                        completedCount: 0,
                        ifIds: []
                    };
                }

                soMap[soId].taskCount++;
                if (status === '3') soMap[soId].completedCount++;

                // Collect IF IDs for this SO
                if (ifList) {
                    var ifArr = Array.isArray(ifList) ? ifList : [ifList];
                    ifArr.forEach(function(ifId) {
                        if (ifId && soMap[soId].ifIds.indexOf(ifId) === -1) {
                            soMap[soId].ifIds.push(ifId);
                            if (ifIds.indexOf(ifId) === -1) ifIds.push(ifId);
                        }
                    });
                }

                // Aggregate by item within SO
                if (!soMap[soId].items[itemId]) {
                    soMap[soId].items[itemId] = {
                        itemName: itemName,
                        pickQty: 0,
                        pickedQty: 0,
                        allPicked: true
                    };
                }
                soMap[soId].items[itemId].pickQty += pickQty;
                soMap[soId].items[itemId].pickedQty += pickedQty;
                if (status !== '3') soMap[soId].items[itemId].allPicked = false;

                return true;
            });

            // Lookup IF tranids
            var ifMap = {};
            if (ifIds.length > 0) {
                var ifSearch = search.create({
                    type: search.Type.ITEM_FULFILLMENT,
                    filters: [['internalid', 'anyof', ifIds]],
                    columns: ['internalid', 'tranid', 'trandate']
                });
                ifSearch.run().each(function(result) {
                    ifMap[result.getValue('internalid')] = {
                        tranid: result.getValue('tranid'),
                        trandate: result.getValue('trandate')
                    };
                    return true;
                });
            }

            var totalSOs = Object.keys(soMap).length;

            // Batch Summary Card
            html += '<div style="background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:16px;">';
            html += '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;">';
            html += '<div style="text-align:center;flex:1;min-width:70px;">';
            html += '<div style="font-size:24px;font-weight:700;color:#3b82f6;">' + totalSOs + '</div>';
            html += '<div style="font-size:11px;color:#64748b;">Sales Orders</div>';
            html += '</div>';
            html += '<div style="text-align:center;flex:1;min-width:70px;">';
            html += '<div style="font-size:24px;font-weight:700;color:#8b5cf6;">' + totalTasks + '</div>';
            html += '<div style="font-size:11px;color:#64748b;">Pick Tasks</div>';
            html += '</div>';
            html += '<div style="text-align:center;flex:1;min-width:70px;">';
            html += '<div style="font-size:24px;font-weight:700;color:#22c55e;">' + completedTasks + '</div>';
            html += '<div style="font-size:11px;color:#64748b;">Completed</div>';
            html += '</div>';
            html += '<div style="text-align:center;flex:1;min-width:70px;">';
            html += '<div style="font-size:24px;font-weight:700;color:#f59e0b;">' + totalPickedQty + '/' + totalPickQty + '</div>';
            html += '<div style="font-size:11px;color:#64748b;">Qty Picked</div>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // Display grouped by SO
            for (var soId in soMap) {
                var so = soMap[soId];
                var allPicked = so.completedCount === so.taskCount;
                var soStatusColor = allPicked ? '#22c55e' : '#f59e0b';
                var soStatusText = allPicked ? 'Complete' : so.completedCount + '/' + so.taskCount + ' Done';

                html += '<div style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);margin-bottom:16px;">';

                // SO Header
                html += '<div style="background:#f8fafc;padding:12px 16px;border-bottom:1px solid #e5e7eb;">';
                html += '<div style="display:flex;justify-content:space-between;align-items:center;">';
                html += '<div>';
                html += '<div style="font-weight:600;color:#1e293b;">' + so.soNumber + '</div>';
                html += '<div style="font-size:12px;color:#64748b;">' + so.customer + '</div>';
                html += '</div>';
                html += '<span style="background:' + soStatusColor + ';color:#fff;padding:4px 10px;border-radius:4px;font-size:12px;">' + soStatusText + '</span>';
                html += '</div>';

                // Show IF details if available
                if (so.ifIds && so.ifIds.length > 0) {
                    html += '<div style="margin-top:10px;padding-top:10px;border-top:1px dashed #e5e7eb;">';
                    html += '<div style="font-size:11px;color:#64748b;margin-bottom:6px;">Item Fulfillments:</div>';
                    so.ifIds.forEach(function(ifId) {
                        var ifInfo = ifMap[ifId] || {};
                        var ifTranid = ifInfo.tranid || 'IF#' + ifId;
                        var ifDate = ifInfo.trandate || '';
                        html += '<div style="display:inline-block;background:#e0f2fe;color:#0369a1;padding:4px 8px;border-radius:4px;font-size:11px;margin-right:6px;margin-bottom:4px;">';
                        html += '<a href="/app/accounting/transactions/itemship.nl?id=' + ifId + '" target="_blank" style="color:#0369a1;text-decoration:none;">' + ifTranid + '</a>';
                        if (ifDate) html += ' <span style="color:#64748b;">(' + ifDate + ')</span>';
                        html += '</div>';
                    });
                    html += '</div>';
                }
                html += '</div>';

                // Items Table
                html += '<table style="width:100%;border-collapse:collapse;">';
                html += '<thead><tr style="background:#fafafa;">';
                html += '<th style="padding:10px 16px;text-align:left;font-size:12px;color:#64748b;font-weight:600;">Item</th>';
                html += '<th style="padding:10px 16px;text-align:center;font-size:12px;color:#64748b;font-weight:600;">Qty</th>';
                html += '<th style="padding:10px 16px;text-align:center;font-size:12px;color:#64748b;font-weight:600;">Status</th>';
                html += '</tr></thead><tbody>';

                // Loop through aggregated items
                for (var itemId in so.items) {
                    var item = so.items[itemId];
                    var statusText = item.allPicked ? 'Picked' : 'Pending';
                    var statusColor = item.allPicked ? '#22c55e' : '#f59e0b';
                    html += '<tr>';
                    html += '<td style="padding:10px 16px;border-top:1px solid #e5e7eb;">' + item.itemName + '</td>';
                    html += '<td style="padding:10px 16px;text-align:center;border-top:1px solid #e5e7eb;">' + item.pickedQty + '/' + item.pickQty + '</td>';
                    html += '<td style="padding:10px 16px;text-align:center;border-top:1px solid #e5e7eb;"><span style="background:' + statusColor + ';color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;">' + statusText + '</span></td>';
                    html += '</tr>';
                }

                html += '</tbody></table>';
                html += '</div>';
            }

            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Render Pick Task Report Page - Detailed SO-wise pick task report
         */
        function renderPickTaskReportPage(response, params) {
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;
            var filterSo = params.filter_so || '';

            var html = getHeader('Pick Task Report', true);

            // Filter section
            html += '<div style="padding:16px;background:#fff;border-bottom:1px solid #e5e7eb;">';
            html += '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">';
            html += '<input type="text" id="soFilter" placeholder="Search SO#..." value="' + (filterSo || '') + '" style="flex:1;min-width:150px;padding:10px 14px;border:1px solid #e5e7eb;border-radius:8px;font-size:14px;">';
            html += '<button onclick="applyFilter()" style="padding:10px 20px;background:#3b82f6;color:#fff;border:none;border-radius:8px;font-size:14px;cursor:pointer;">Filter</button>';
            html += '<button onclick="clearFilter()" style="padding:10px 20px;background:#6b7280;color:#fff;border:none;border-radius:8px;font-size:14px;cursor:pointer;">Clear</button>';
            html += '</div>';
            html += '</div>';

            // Location info
            html += '<div style="padding:12px 16px;background:#f0fdf4;border-bottom:1px solid #bbf7d0;">';
            html += '<div style="display:flex;justify-content:space-between;align-items:center;">';
            html += '<span style="font-size:13px;color:#166534;">📍 ' + locationName + '</span>';
            html += '<a href="' + getSuiteletUrl('landing', {location_id: locationId, location_name: locationName}) + '" style="color:#3b82f6;font-size:13px;text-decoration:none;">← Back to Picking</a>';
            html += '</div>';
            html += '</div>';

            // Get pick task record type ID dynamically
            var pickTaskRecTypeId = '';
            try {
                var recTypeSearch = search.create({
                    type: 'customrecordtype',
                    filters: [['scriptid', 'is', 'customrecord_wms_pick_task']],
                    columns: ['internalid']
                });
                recTypeSearch.run().each(function(result) {
                    pickTaskRecTypeId = result.getValue('internalid');
                    return false;
                });
            } catch(e) {
                log.debug('Get record type ID', e.message);
            }

            // Search for pick tasks
            var soMap = {};
            var ifIds = [];
            var allAssignees = {}; // Track all unique assignees

            try {
                var taskFilters = [];

                // Only filter by location if one is selected (location is on the batch)
                if (locationId) {
                    taskFilters.push(['custrecord_wpt_batch.custrecord_wpb_location', 'anyof', locationId]);
                }

                // Filter by SO if specified
                if (filterSo) {
                    if (taskFilters.length > 0) taskFilters.push('AND');
                    taskFilters.push(['custrecord_wpt_sales_order.tranid', 'contains', filterSo]);
                }

                // If no filters, get all pick tasks
                if (taskFilters.length === 0) {
                    taskFilters.push(['custrecord_wpt_status', 'noneof', '@NONE@']);
                }

                var taskSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: taskFilters,
                    columns: [
                        search.createColumn({name: 'internalid'}),
                        search.createColumn({name: 'custrecord_wpt_sales_order'}),
                        search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'}),
                        search.createColumn({name: 'custrecord_wpt_customer'}),
                        search.createColumn({name: 'companyname', join: 'custrecord_wpt_customer'}),
                        search.createColumn({name: 'custrecord_wpt_item'}),
                        search.createColumn({name: 'itemid', join: 'custrecord_wpt_item'}),
                        search.createColumn({name: 'custrecord_wpt_pick_qty'}),
                        search.createColumn({name: 'custrecord_wpt_picked_qty'}),
                        search.createColumn({name: 'custrecord_wpt_status'}),
                        search.createColumn({name: 'custrecord_wpt_batch'}),
                        search.createColumn({name: 'custrecord_wpt_if_list'}),
                        search.createColumn({name: 'custrecord_wpt_assignee'})
                    ]
                });

                var processedTaskIds = {}; // Track unique task IDs to prevent duplicates

                taskSearch.run().each(function(result) {
                    var taskId = result.getValue('internalid');

                    // Skip if already processed (duplicate from multi-select field)
                    if (processedTaskIds[taskId]) {
                        return true;
                    }
                    processedTaskIds[taskId] = true;

                    var soId = result.getValue('custrecord_wpt_sales_order');
                    if (!soId) return true;

                    var soTranid = result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'}) || 'SO#' + soId;
                    var customer = result.getValue({name: 'companyname', join: 'custrecord_wpt_customer'}) || '';

                    if (!soMap[soId]) {
                        soMap[soId] = {
                            soId: soId,
                            soTranid: soTranid,
                            customer: customer,
                            tasks: [],
                            totalPickQty: 0,
                            totalPickedQty: 0,
                            ifSet: {}
                        };
                    }

                    var pickQty = parseFloat(result.getValue('custrecord_wpt_pick_qty')) || 0;
                    var pickedQty = parseFloat(result.getValue('custrecord_wpt_picked_qty')) || 0;
                    var status = result.getValue('custrecord_wpt_status');
                    var ifList = result.getValue('custrecord_wpt_if_list') || '';
                    var assigneeName = result.getText('custrecord_wpt_assignee') || '';

                    // Track unique assignees
                    if (assigneeName) {
                        var assigneeNames = assigneeName.split(',');
                        assigneeNames.forEach(function(name) {
                            name = name.trim();
                            if (name) allAssignees[name] = true;
                        });
                    }

                    soMap[soId].tasks.push({
                        taskId: taskId,
                        item: result.getValue({name: 'itemid', join: 'custrecord_wpt_item'}) || result.getText('custrecord_wpt_item') || 'Item',
                        itemId: result.getValue('custrecord_wpt_item'),
                        pickQty: pickQty,
                        pickedQty: pickedQty,
                        status: status,
                        statusText: getStatusText(status),
                        batch: result.getText('custrecord_wpt_batch') || '',
                        ifList: ifList,
                        assignee: assigneeName
                    });

                    soMap[soId].totalPickQty += pickQty;
                    soMap[soId].totalPickedQty += pickedQty;

                    // Collect IF IDs
                    if (ifList) {
                        var ifArr = ifList.split(',');
                        ifArr.forEach(function(ifId) {
                            ifId = ifId.trim();
                            if (ifId) {
                                soMap[soId].ifSet[ifId] = true;
                                if (ifIds.indexOf(ifId) === -1) ifIds.push(ifId);
                            }
                        });
                    }

                    return true;
                });
            } catch(e) {
                log.error('Pick Task Report Search Error', e);
            }

            // Lookup IF tranids
            var ifMap = {};
            if (ifIds.length > 0) {
                try {
                    var ifSearch = search.create({
                        type: search.Type.ITEM_FULFILLMENT,
                        filters: [['internalid', 'anyof', ifIds]],
                        columns: ['internalid', 'tranid', 'trandate']
                    });
                    ifSearch.run().each(function(result) {
                        ifMap[result.getValue('internalid')] = {
                            tranid: result.getValue('tranid'),
                            trandate: result.getValue('trandate')
                        };
                        return true;
                    });
                } catch(e) {}
            }

            // Summary stats
            var soCount = Object.keys(soMap).length;
            var totalTasks = 0;
            var completedTasks = 0;
            var pendingTasks = 0;
            var inProgressTasks = 0;

            for (var soId in soMap) {
                soMap[soId].tasks.forEach(function(t) {
                    totalTasks++;
                    if (t.status === '3' || t.status === '5') completedTasks++;
                    else if (t.status === '1') pendingTasks++;
                    else if (t.status === '2' || t.status === '4') inProgressTasks++;
                });
            }

            var assigneeList = Object.keys(allAssignees);

            // Stats bar
            html += '<div style="padding:16px;background:#fff;border-bottom:1px solid #e5e7eb;">';
            html += '<div style="display:flex;gap:12px;flex-wrap:wrap;">';
            html += '<div style="flex:1;min-width:70px;background:#f0f9ff;padding:12px;border-radius:8px;text-align:center;">';
            html += '<div style="font-size:18px;font-weight:700;color:#0369a1;">' + soCount + '</div>';
            html += '<div style="font-size:10px;color:#64748b;">SOs</div>';
            html += '</div>';
            html += '<div style="flex:1;min-width:70px;background:#f1f5f9;padding:12px;border-radius:8px;text-align:center;">';
            html += '<div style="font-size:18px;font-weight:700;color:#475569;">' + totalTasks + '</div>';
            html += '<div style="font-size:10px;color:#64748b;">Total</div>';
            html += '</div>';
            html += '<div style="flex:1;min-width:70px;background:#fef3c7;padding:12px;border-radius:8px;text-align:center;">';
            html += '<div style="font-size:18px;font-weight:700;color:#d97706;">' + pendingTasks + '</div>';
            html += '<div style="font-size:10px;color:#64748b;">Pending</div>';
            html += '</div>';
            html += '<div style="flex:1;min-width:70px;background:#dbeafe;padding:12px;border-radius:8px;text-align:center;">';
            html += '<div style="font-size:18px;font-weight:700;color:#2563eb;">' + inProgressTasks + '</div>';
            html += '<div style="font-size:10px;color:#64748b;">In Progress</div>';
            html += '</div>';
            html += '<div style="flex:1;min-width:70px;background:#dcfce7;padding:12px;border-radius:8px;text-align:center;">';
            html += '<div style="font-size:18px;font-weight:700;color:#16a34a;">' + completedTasks + '</div>';
            html += '<div style="font-size:10px;color:#64748b;">Done</div>';
            html += '</div>';
            html += '</div>';

            // Assignees section
            if (assigneeList.length > 0) {
                html += '<div style="margin-top:12px;padding-top:12px;border-top:1px solid #e5e7eb;">';
                html += '<div style="font-size:11px;color:#64748b;margin-bottom:8px;">Assignees:</div>';
                html += '<div style="display:flex;flex-wrap:wrap;gap:6px;">';
                assigneeList.forEach(function(name) {
                    html += '<span style="background:#e0e7ff;color:#4338ca;padding:4px 10px;border-radius:12px;font-size:12px;">' + name + '</span>';
                });
                html += '</div>';
                html += '</div>';
            }
            html += '</div>';

            // Action bar (hidden by default, shown when tasks selected)
            html += '<div id="actionBar" style="display:none;position:fixed;bottom:0;left:0;right:0;background:#1e293b;padding:12px 16px;z-index:1000;box-shadow:0 -2px 10px rgba(0,0,0,0.2);">';
            html += '<div style="display:flex;justify-content:space-between;align-items:center;max-width:600px;margin:0 auto;">';
            html += '<div style="color:#fff;font-size:14px;"><span id="selectedCount">0</span> task(s) selected</div>';
            html += '<div style="display:flex;gap:10px;">';
            html += '<button type="button" onclick="clearSelection()" style="padding:10px 16px;background:#475569;color:#fff;border:none;border-radius:6px;font-size:13px;cursor:pointer;">Clear</button>';
            html += '<button type="button" onclick="cancelSelectedTasks()" style="padding:10px 20px;background:#ef4444;color:#fff;border:none;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;">Cancel Tasks</button>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // SO-wise report
            html += '<div style="padding:16px;padding-bottom:80px;">';

            if (soCount === 0) {
                html += '<div style="text-align:center;padding:40px;color:#64748b;">';
                html += '<div style="font-size:48px;margin-bottom:16px;">📋</div>';
                html += '<div style="font-size:16px;">No pick tasks found</div>';
                if (filterSo) html += '<div style="font-size:13px;margin-top:8px;">Try a different search term</div>';
                html += '</div>';
            } else {
                // Loop through SOs
                for (var soId in soMap) {
                    var so = soMap[soId];
                    var soProgress = so.totalPickQty > 0 ? Math.round((so.totalPickedQty / so.totalPickQty) * 100) : 0;
                    var soStatusColor = soProgress === 100 ? '#22c55e' : (soProgress > 0 ? '#f59e0b' : '#94a3b8');

                    html += '<div style="background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,0.1);margin-bottom:16px;overflow:hidden;">';

                    // SO Header
                    html += '<div style="background:#f8fafc;padding:14px 16px;border-bottom:1px solid #e5e7eb;">';
                    html += '<div style="display:flex;justify-content:space-between;align-items:center;">';
                    html += '<div>';
                    html += '<a href="/app/accounting/transactions/salesord.nl?id=' + so.soId + '" target="_blank" style="font-weight:600;color:#0369a1;text-decoration:none;font-size:15px;">' + so.soTranid + '</a>';
                    html += '<div style="font-size:12px;color:#64748b;margin-top:2px;">' + so.customer + '</div>';
                    html += '</div>';
                    html += '<div style="text-align:right;">';
                    html += '<div style="font-size:13px;color:#1e293b;font-weight:600;">' + so.totalPickedQty + ' / ' + so.totalPickQty + '</div>';
                    html += '<div style="width:80px;height:6px;background:#e5e7eb;border-radius:3px;margin-top:4px;">';
                    html += '<div style="width:' + soProgress + '%;height:100%;background:' + soStatusColor + ';border-radius:3px;"></div>';
                    html += '</div>';
                    html += '</div>';
                    html += '</div>';

                    // IF Links
                    var soIfIds = Object.keys(so.ifSet);
                    if (soIfIds.length > 0) {
                        html += '<div style="margin-top:10px;padding-top:10px;border-top:1px dashed #e5e7eb;">';
                        html += '<span style="font-size:11px;color:#64748b;margin-right:8px;">IF:</span>';
                        soIfIds.forEach(function(ifId) {
                            var ifInfo = ifMap[ifId] || {};
                            var ifTranid = ifInfo.tranid || 'IF#' + ifId;
                            html += '<a href="/app/accounting/transactions/itemship.nl?id=' + ifId + '" target="_blank" style="display:inline-block;background:#dbeafe;color:#1d4ed8;padding:3px 8px;border-radius:4px;font-size:11px;margin-right:4px;text-decoration:none;">' + ifTranid + '</a>';
                        });
                        html += '</div>';
                    }
                    html += '</div>';

                    // Tasks Table
                    html += '<table style="width:100%;border-collapse:collapse;font-size:13px;" class="task-table" data-soid="' + so.soId + '">';
                    html += '<thead>';
                    html += '<tr style="background:#fafafa;">';
                    html += '<th style="padding:10px 8px;text-align:center;width:36px;"><input type="checkbox" class="select-all-so" data-soid="' + so.soId + '" onchange="toggleSoTasks(this)"></th>';
                    html += '<th style="padding:10px 8px;text-align:center;font-weight:600;color:#64748b;font-size:11px;">ID</th>';
                    html += '<th style="padding:10px 12px;text-align:left;font-weight:600;color:#64748b;font-size:11px;">ITEM</th>';
                    html += '<th style="padding:10px 8px;text-align:center;font-weight:600;color:#64748b;font-size:11px;">QTY</th>';
                    html += '<th style="padding:10px 8px;text-align:left;font-weight:600;color:#64748b;font-size:11px;">ASSIGNEE</th>';
                    html += '<th style="padding:10px 12px;text-align:center;font-weight:600;color:#64748b;font-size:11px;">STATUS</th>';
                    html += '</tr>';
                    html += '</thead>';
                    html += '<tbody>';

                    so.tasks.forEach(function(task) {
                        var statusBg = getStatusBgColor(task.status);
                        var statusColor = getStatusFgColor(task.status);
                        var canCancel = task.status !== '3' && task.status !== '5'; // Can't cancel picked or already cancelled

                        html += '<tr style="border-top:1px solid #f1f5f9;" data-taskid="' + task.taskId + '">';
                        html += '<td style="padding:10px 8px;text-align:center;">';
                        if (canCancel) {
                            html += '<input type="checkbox" class="task-checkbox" data-taskid="' + task.taskId + '" data-soid="' + so.soId + '" onchange="updateSelection()">';
                        } else {
                            html += '<span style="color:#cbd5e1;">-</span>';
                        }
                        html += '</td>';
                        html += '<td style="padding:10px 8px;text-align:center;">';
                        html += '<a href="/app/common/custom/custrecordentry.nl?rectype=' + pickTaskRecTypeId + '&id=' + task.taskId + '" target="_blank" style="color:#3b82f6;text-decoration:none;font-weight:500;">' + task.taskId + '</a>';
                        html += '</td>';
                        html += '<td style="padding:10px 12px;">';
                        html += '<div style="font-weight:500;color:#1e293b;">' + truncateText(task.item, 25) + '</div>';
                        if (task.batch) html += '<div style="font-size:11px;color:#64748b;">Batch: ' + task.batch + '</div>';
                        html += '</td>';
                        html += '<td style="padding:10px 8px;text-align:center;font-weight:600;">' + task.pickedQty + '/' + task.pickQty + '</td>';
                        html += '<td style="padding:10px 8px;font-size:11px;color:#64748b;">' + (task.assignee || '-') + '</td>';
                        html += '<td style="padding:10px 12px;text-align:center;">';
                        html += '<span style="background:' + statusBg + ';color:' + statusColor + ';padding:3px 8px;border-radius:4px;font-size:11px;font-weight:500;">' + task.statusText + '</span>';
                        html += '</td>';
                        html += '</tr>';
                    });

                    html += '</tbody></table>';
                    html += '</div>';
                }
            }

            html += '</div>';

            // JavaScript for filter and task selection
            html += '<script>';
            html += 'var cancelUrl = "' + getSuiteletUrl('cancel_tasks') + '";';

            // Filter functions
            html += 'function applyFilter(){';
            html += 'var so=document.getElementById("soFilter").value;';
            html += 'window.location.href="' + getSuiteletUrl('pick_task_report', {location_id: locationId, location_name: locationName}) + '&filter_so="+encodeURIComponent(so);';
            html += '}';
            html += 'function clearFilter(){';
            html += 'window.location.href="' + getSuiteletUrl('pick_task_report', {location_id: locationId, location_name: locationName}) + '";';
            html += '}';
            html += 'document.getElementById("soFilter").addEventListener("keypress",function(e){if(e.key==="Enter")applyFilter();});';

            // Selection functions
            html += 'function toggleSoTasks(checkbox){';
            html += '  var soId = checkbox.dataset.soid;';
            html += '  var checked = checkbox.checked;';
            html += '  document.querySelectorAll(".task-checkbox[data-soid=\\""+soId+"\\"]").forEach(function(cb){cb.checked=checked;});';
            html += '  updateSelection();';
            html += '}';

            html += 'function updateSelection(){';
            html += '  var selected = document.querySelectorAll(".task-checkbox:checked");';
            html += '  var count = selected.length;';
            html += '  document.getElementById("selectedCount").textContent = count;';
            html += '  document.getElementById("actionBar").style.display = count > 0 ? "block" : "none";';
            html += '  document.querySelectorAll(".select-all-so").forEach(function(sa){';
            html += '    var soId = sa.dataset.soid;';
            html += '    var total = document.querySelectorAll(".task-checkbox[data-soid=\\""+soId+"\\"]").length;';
            html += '    var checked = document.querySelectorAll(".task-checkbox[data-soid=\\""+soId+"\\"]:checked").length;';
            html += '    sa.checked = total > 0 && checked === total;';
            html += '    sa.indeterminate = checked > 0 && checked < total;';
            html += '  });';
            html += '}';

            html += 'function clearSelection(){';
            html += '  document.querySelectorAll(".task-checkbox:checked").forEach(function(cb){cb.checked=false;});';
            html += '  document.querySelectorAll(".select-all-so").forEach(function(sa){sa.checked=false;sa.indeterminate=false;});';
            html += '  updateSelection();';
            html += '}';

            html += 'function showProcessingOverlay(msg){';
            html += '  var overlay = document.createElement("div");';
            html += '  overlay.id = "processingOverlay";';
            html += '  overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.7);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:9999;";';
            html += '  overlay.innerHTML = "<div style=\\"width:50px;height:50px;border:4px solid #fff;border-top-color:#3b82f6;border-radius:50%;animation:spin 1s linear infinite;\\"></div><div style=\\"color:#fff;margin-top:16px;font-size:16px;\\">"+msg+"</div>";';
            html += '  var style = document.createElement("style");';
            html += '  style.textContent = "@keyframes spin{to{transform:rotate(360deg)}}";';
            html += '  document.head.appendChild(style);';
            html += '  document.body.appendChild(overlay);';
            html += '}';

            html += 'function hideProcessingOverlay(){';
            html += '  var overlay = document.getElementById("processingOverlay");';
            html += '  if(overlay) overlay.remove();';
            html += '}';

            html += 'function cancelSelectedTasks(){';
            html += '  var selected = document.querySelectorAll(".task-checkbox:checked");';
            html += '  if(selected.length === 0) return;';
            html += '  if(!confirm("Are you sure you want to cancel " + selected.length + " task(s)?")) return;';
            html += '  var taskIds = [];';
            html += '  selected.forEach(function(cb){taskIds.push(cb.dataset.taskid);});';
            html += '  showProcessingOverlay("Cancelling " + taskIds.length + " task(s)...");';
            html += '  fetch(cancelUrl, {';
            html += '    method: "POST",';
            html += '    headers: {"Content-Type": "application/json"},';
            html += '    body: JSON.stringify({task_ids: taskIds})';
            html += '  })';
            html += '  .then(function(r){return r.json();})';
            html += '  .then(function(data){';
            html += '    hideProcessingOverlay();';
            html += '    if(data.success || data.cancelled > 0){';
            html += '      showProcessingOverlay(data.message);';
            html += '      window.location.href = window.location.href;';
            html += '    } else {';
            html += '      alert("Error: " + data.message);';
            html += '    }';
            html += '  })';
            html += '  .catch(function(e){';
            html += '    hideProcessingOverlay();';
            html += '    alert("Error: " + e.message);';
            html += '  });';
            html += '}';

            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Render Reverse Pick Page - List IFs with pick tasks
         */
        function renderReversePickPage(response, params) {
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;
            var filterIf = params.filter_if || '';
            var filterSo = params.filter_so || '';

            var html = getHeader('Reverse Pick', true);

            // Filter section
            html += '<div style="padding:16px;background:#fff;border-bottom:1px solid #e5e7eb;">';
            html += '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">';
            html += '<input type="text" id="ifFilter" placeholder="IF Number..." value="' + filterIf + '" style="flex:1;min-width:120px;padding:10px 14px;border:1px solid #e5e7eb;border-radius:8px;font-size:14px;">';
            html += '<input type="text" id="soFilter" placeholder="SO Number..." value="' + filterSo + '" style="flex:1;min-width:120px;padding:10px 14px;border:1px solid #e5e7eb;border-radius:8px;font-size:14px;">';
            html += '<button onclick="applyFilter()" style="padding:10px 20px;background:#3b82f6;color:#fff;border:none;border-radius:8px;font-size:14px;cursor:pointer;">Filter</button>';
            html += '<button onclick="clearFilter()" style="padding:10px 20px;background:#6b7280;color:#fff;border:none;border-radius:8px;font-size:14px;cursor:pointer;">Clear</button>';
            html += '</div>';
            html += '</div>';

            // Location info
            html += '<div style="padding:12px 16px;background:#fef3c7;border-bottom:1px solid #fcd34d;">';
            html += '<div style="display:flex;justify-content:space-between;align-items:center;">';
            html += '<span style="font-size:13px;color:#92400e;">⚠️ Reverse Pick - Select IF to reverse</span>';
            html += '<a href="' + getSuiteletUrl('landing', {location_id: locationId, location_name: locationName}) + '" style="color:#3b82f6;font-size:13px;text-decoration:none;">← Back to Picking</a>';
            html += '</div>';
            html += '</div>';

            // Search for IFs with pick tasks
            var ifList = [];
            var processedIfs = {};

            try {
                // Find pick tasks that have IF list populated
                var taskFilters = [
                    ['custrecord_wpt_if_list', 'isnotempty', '']
                ];

                if (locationId) {
                    taskFilters.push('AND');
                    taskFilters.push(['custrecord_wpt_batch.custrecord_wpb_location', 'anyof', locationId]);
                }

                if (filterSo) {
                    taskFilters.push('AND');
                    taskFilters.push(['custrecord_wpt_sales_order.tranid', 'contains', filterSo]);
                }

                var taskSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: taskFilters,
                    columns: [
                        'custrecord_wpt_if_list',
                        'custrecord_wpt_sales_order',
                        search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'})
                    ]
                });

                // Collect unique IF IDs
                var ifSoMap = {};
                taskSearch.run().each(function(result) {
                    var ifListStr = result.getValue('custrecord_wpt_if_list') || '';
                    var soId = result.getValue('custrecord_wpt_sales_order');
                    var soTranid = result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'}) || '';

                    if (ifListStr) {
                        var ifIds = ifListStr.split(',');
                        ifIds.forEach(function(ifId) {
                            ifId = ifId.trim();
                            if (ifId && !ifSoMap[ifId]) {
                                ifSoMap[ifId] = {soId: soId, soTranid: soTranid};
                            }
                        });
                    }
                    return true;
                });

                // Lookup IF details
                var ifIds = Object.keys(ifSoMap);
                if (ifIds.length > 0) {
                    var ifFilters = [['internalid', 'anyof', ifIds]];
                    if (filterIf) {
                        ifFilters.push('AND');
                        ifFilters.push(['tranid', 'contains', filterIf]);
                    }

                    var ifSearch = search.create({
                        type: search.Type.ITEM_FULFILLMENT,
                        filters: ifFilters,
                        columns: [
                            'internalid',
                            'tranid',
                            'trandate',
                            'entity',
                            'createdfrom',
                            search.createColumn({name: 'tranid', join: 'createdfrom'})
                        ]
                    });

                    ifSearch.run().each(function(result) {
                        var ifId = result.getValue('internalid');
                        if (!processedIfs[ifId]) {
                            processedIfs[ifId] = true;
                            ifList.push({
                                ifId: ifId,
                                ifTranid: result.getValue('tranid'),
                                ifDate: result.getValue('trandate'),
                                customer: result.getText('entity') || '',
                                soId: result.getValue('createdfrom'),
                                soTranid: result.getValue({name: 'tranid', join: 'createdfrom'}) || ifSoMap[ifId].soTranid || ''
                            });
                        }
                        return true;
                    });
                }
            } catch(e) {
                log.error('Reverse Pick Search Error', e);
            }

            // Stats
            html += '<div style="padding:16px;background:#fff;border-bottom:1px solid #e5e7eb;">';
            html += '<div style="font-size:14px;color:#1e293b;font-weight:600;">' + ifList.length + ' Item Fulfillments found</div>';
            html += '</div>';

            // IF List
            html += '<div style="padding:16px;">';

            if (ifList.length === 0) {
                html += '<div style="text-align:center;padding:40px;color:#64748b;">';
                html += '<div style="font-size:48px;margin-bottom:16px;">📦</div>';
                html += '<div style="font-size:16px;">No Item Fulfillments found</div>';
                html += '<div style="font-size:13px;margin-top:8px;">Only IFs created from WMS picking are shown</div>';
                html += '</div>';
            } else {
                ifList.forEach(function(ifRec) {
                    html += '<div style="background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,0.1);margin-bottom:12px;overflow:hidden;">';
                    html += '<a href="' + getSuiteletUrl('reverse_pick_detail', {location_id: locationId, location_name: locationName, if_id: ifRec.ifId}) + '" style="display:block;padding:16px;text-decoration:none;">';
                    html += '<div style="display:flex;justify-content:space-between;align-items:center;">';
                    html += '<div>';
                    html += '<div style="font-weight:600;color:#0369a1;font-size:15px;">' + ifRec.ifTranid + '</div>';
                    html += '<div style="font-size:12px;color:#64748b;margin-top:4px;">SO: ' + ifRec.soTranid + '</div>';
                    html += '<div style="font-size:11px;color:#94a3b8;margin-top:2px;">' + ifRec.customer + ' • ' + ifRec.ifDate + '</div>';
                    html += '</div>';
                    html += '<div style="color:#64748b;font-size:20px;">→</div>';
                    html += '</div>';
                    html += '</a>';
                    html += '</div>';
                });
            }

            html += '</div>';

            // JavaScript
            html += '<script>';
            html += 'function applyFilter(){';
            html += 'var ifNum=document.getElementById("ifFilter").value;';
            html += 'var soNum=document.getElementById("soFilter").value;';
            html += 'var url="' + getSuiteletUrl('reverse_pick', {location_id: locationId, location_name: locationName}) + '";';
            html += 'if(ifNum)url+="&filter_if="+encodeURIComponent(ifNum);';
            html += 'if(soNum)url+="&filter_so="+encodeURIComponent(soNum);';
            html += 'window.location.href=url;';
            html += '}';
            html += 'function clearFilter(){';
            html += 'window.location.href="' + getSuiteletUrl('reverse_pick', {location_id: locationId, location_name: locationName}) + '";';
            html += '}';
            html += 'document.getElementById("ifFilter").addEventListener("keypress",function(e){if(e.key==="Enter")applyFilter();});';
            html += 'document.getElementById("soFilter").addEventListener("keypress",function(e){if(e.key==="Enter")applyFilter();});';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Render Reverse Pick Detail Page - Show pick tasks for specific IF
         */
        function renderReversePickDetailPage(response, params) {
            var location = getCurrentLocation(params);
            var locationId = location.id;
            var locationName = location.name;
            var ifId = params.if_id;

            if (!ifId) {
                response.write('<html><body>IF ID required</body></html>');
                return;
            }

            // Load IF details
            var ifRec;
            try {
                ifRec = record.load({type: record.Type.ITEM_FULFILLMENT, id: ifId});
            } catch(e) {
                response.write('<html><body>Item Fulfillment not found</body></html>');
                return;
            }

            var ifTranid = ifRec.getValue('tranid');
            var ifDate = ifRec.getText('trandate');
            var soId = ifRec.getValue('createdfrom');
            var customer = ifRec.getText('entity');

            // Get SO tranid
            var soTranid = '';
            try {
                var soLookup = search.lookupFields({
                    type: search.Type.SALES_ORDER,
                    id: soId,
                    columns: ['tranid']
                });
                soTranid = soLookup.tranid || '';
            } catch(e) {}

            var html = getHeader('Reverse Pick - ' + ifTranid, true);

            // Back link
            html += '<div style="padding:12px 16px;background:#fff;border-bottom:1px solid #e5e7eb;">';
            html += '<a href="' + getSuiteletUrl('reverse_pick', {location_id: locationId, location_name: locationName}) + '" style="color:#3b82f6;font-size:13px;text-decoration:none;">← Back to IF List</a>';
            html += '</div>';

            // IF Header
            html += '<div style="padding:16px;background:#fff;border-bottom:1px solid #e5e7eb;">';
            html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;">';
            html += '<div>';
            html += '<h2 style="margin:0;font-size:18px;color:#1e293b;">' + ifTranid + '</h2>';
            html += '<div style="font-size:13px;color:#64748b;margin-top:4px;">SO: <a href="/app/accounting/transactions/salesord.nl?id=' + soId + '" target="_blank" style="color:#0369a1;">' + soTranid + '</a></div>';
            html += '<div style="font-size:12px;color:#94a3b8;margin-top:2px;">' + customer + ' • ' + ifDate + '</div>';
            html += '</div>';
            html += '<a href="/app/accounting/transactions/itemship.nl?id=' + ifId + '" target="_blank" style="background:#e0f2fe;color:#0369a1;padding:8px 14px;border-radius:6px;font-size:12px;text-decoration:none;">View IF</a>';
            html += '</div>';
            html += '</div>';

            // Get IF line details
            var ifLines = [];
            var lineCount = ifRec.getLineCount({sublistId: 'item'});
            for (var i = 0; i < lineCount; i++) {
                ifLines.push({
                    line: i,
                    itemId: ifRec.getSublistValue({sublistId: 'item', fieldId: 'item', line: i}),
                    itemName: ifRec.getSublistText({sublistId: 'item', fieldId: 'item', line: i}),
                    quantity: parseFloat(ifRec.getSublistValue({sublistId: 'item', fieldId: 'quantity', line: i})) || 0,
                    orderLine: ifRec.getSublistValue({sublistId: 'item', fieldId: 'orderline', line: i})
                });
            }

            // Search for pick tasks associated with this IF (by SO, then filter by IF list in JS)
            var pickTasks = [];
            log.debug('Reverse Pick Detail', 'Searching tasks for SO: ' + soId + ', IF: ' + ifId);
            try {
                var taskSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: [
                        ['custrecord_wpt_sales_order', 'anyof', soId],
                        'AND',
                        ['custrecord_wpt_status', 'anyof', ['3', '4']] // Picked or Partial
                    ],
                    columns: [
                        'internalid',
                        'custrecord_wpt_sales_order',
                        search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'}),
                        'custrecord_wpt_item',
                        search.createColumn({name: 'itemid', join: 'custrecord_wpt_item'}),
                        'custrecord_wpt_pick_qty',
                        'custrecord_wpt_picked_qty',
                        'custrecord_wpt_status',
                        'custrecord_wpt_batch',
                        'custrecord_wpt_assignee',
                        'custrecord_wpt_if_list'
                    ]
                });

                var processedTaskIds = {};
                var totalFound = 0;
                taskSearch.run().each(function(result) {
                    var taskId = result.getValue('internalid');
                    if (processedTaskIds[taskId]) return true;
                    processedTaskIds[taskId] = true;
                    totalFound++;

                    // Check if this IF is in the task's IF list
                    var taskIfList = result.getValue('custrecord_wpt_if_list');
                    var hasThisIf = false;

                    log.debug('Task IF List Check', 'Task: ' + taskId + ', IF List raw: ' + JSON.stringify(taskIfList) + ', Type: ' + typeof taskIfList);

                    if (taskIfList) {
                        if (Array.isArray(taskIfList)) {
                            hasThisIf = taskIfList.indexOf(String(ifId)) !== -1 || taskIfList.indexOf(Number(ifId)) !== -1;
                        } else {
                            // Could be comma-separated string or single value
                            var ifListStr = String(taskIfList);
                            hasThisIf = ifListStr === String(ifId) || ifListStr.split(',').indexOf(String(ifId)) !== -1;
                        }
                    }

                    log.debug('Task IF Match', 'Task: ' + taskId + ', Looking for IF: ' + ifId + ', Has it: ' + hasThisIf);

                    if (!hasThisIf) return true; // Skip if this IF not in list

                    pickTasks.push({
                        taskId: taskId,
                        soTranid: result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'}) || '',
                        item: result.getValue({name: 'itemid', join: 'custrecord_wpt_item'}) || result.getText('custrecord_wpt_item') || '',
                        itemId: result.getValue('custrecord_wpt_item'),
                        pickQty: parseFloat(result.getValue('custrecord_wpt_pick_qty')) || 0,
                        pickedQty: parseFloat(result.getValue('custrecord_wpt_picked_qty')) || 0,
                        status: result.getValue('custrecord_wpt_status'),
                        batch: result.getText('custrecord_wpt_batch') || '',
                        assignee: result.getText('custrecord_wpt_assignee') || ''
                    });
                    return true;
                });
                log.debug('Reverse Pick Search Result', 'Total tasks found for SO: ' + totalFound + ', Matched IF: ' + pickTasks.length);
            } catch(e) {
                log.error('Reverse Pick Detail Search Error', e);
            }

            // IF Lines Section
            html += '<div style="padding:16px;background:#f8fafc;">';
            html += '<h3 style="margin:0 0 12px 0;font-size:14px;color:#64748b;">IF Lines (' + ifLines.length + ')</h3>';
            html += '<table style="width:100%;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">';
            html += '<thead><tr style="background:#f1f5f9;">';
            html += '<th style="padding:10px 12px;text-align:left;font-size:11px;color:#64748b;">ITEM</th>';
            html += '<th style="padding:10px 12px;text-align:center;font-size:11px;color:#64748b;">QTY</th>';
            html += '</tr></thead><tbody>';

            ifLines.forEach(function(line) {
                html += '<tr style="border-top:1px solid #f1f5f9;">';
                html += '<td style="padding:10px 12px;font-size:13px;">' + line.itemName + '</td>';
                html += '<td style="padding:10px 12px;text-align:center;font-weight:600;">' + line.quantity + '</td>';
                html += '</tr>';
            });

            html += '</tbody></table>';
            html += '</div>';

            // Pick Tasks Section
            html += '<div style="padding:16px;">';
            html += '<h3 style="margin:0 0 12px 0;font-size:14px;color:#64748b;">Associated Pick Tasks (' + pickTasks.length + ')</h3>';

            if (pickTasks.length > 0) {
                html += '<table style="width:100%;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">';
                html += '<thead><tr style="background:#f1f5f9;">';
                html += '<th style="padding:10px 12px;text-align:left;font-size:11px;color:#64748b;">ITEM</th>';
                html += '<th style="padding:10px 8px;text-align:center;font-size:11px;color:#64748b;">PICK QTY</th>';
                html += '<th style="padding:10px 8px;text-align:center;font-size:11px;color:#64748b;">PICKED</th>';
                html += '<th style="padding:10px 12px;text-align:center;font-size:11px;color:#64748b;">STATUS</th>';
                html += '</tr></thead><tbody>';

                pickTasks.forEach(function(task) {
                    var statusBg = getStatusBgColor(task.status);
                    var statusColor = getStatusFgColor(task.status);

                    html += '<tr style="border-top:1px solid #f1f5f9;">';
                    html += '<td style="padding:10px 12px;">';
                    html += '<div style="font-size:13px;font-weight:500;">' + truncateText(task.item, 25) + '</div>';
                    if (task.batch) html += '<div style="font-size:11px;color:#64748b;">Batch: ' + task.batch + '</div>';
                    html += '</td>';
                    html += '<td style="padding:10px 8px;text-align:center;">' + task.pickQty + '</td>';
                    html += '<td style="padding:10px 8px;text-align:center;font-weight:600;">' + task.pickedQty + '</td>';
                    html += '<td style="padding:10px 12px;text-align:center;">';
                    html += '<span style="background:' + statusBg + ';color:' + statusColor + ';padding:3px 8px;border-radius:4px;font-size:11px;">' + getStatusText(task.status) + '</span>';
                    html += '</td>';
                    html += '</tr>';
                });

                html += '</tbody></table>';
            } else {
                html += '<div style="text-align:center;padding:20px;color:#64748b;">No pick tasks found for this IF</div>';
            }

            html += '</div>';

            // Reverse Pick Button Area
            html += '<div id="actionArea" style="padding:16px;background:#fff;border-top:1px solid #e5e7eb;position:sticky;bottom:0;">';
            html += '<button id="reverseBtn" onclick="confirmReverse()" style="width:100%;padding:14px;background:#dc2626;color:#fff;border:none;border-radius:8px;font-size:15px;font-weight:600;cursor:pointer;">↩️ Reverse Pick (Delete IF)</button>';
            html += '<div id="helpText" style="font-size:11px;color:#64748b;text-align:center;margin-top:8px;">This will delete the IF and restore pick task quantities</div>';
            html += '</div>';

            // Processing Overlay (hidden initially)
            html += '<div id="processingOverlay" style="display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:1000;justify-content:center;align-items:center;">';
            html += '<div style="background:#fff;padding:30px 40px;border-radius:12px;text-align:center;min-width:280px;">';
            html += '<div id="processingIcon" style="font-size:40px;margin-bottom:16px;">⏳</div>';
            html += '<div id="processingTitle" style="font-size:16px;font-weight:600;color:#1e293b;margin-bottom:8px;">Processing Reverse Pick</div>';
            html += '<div id="processingStatus" style="font-size:13px;color:#64748b;margin-bottom:12px;">Starting...</div>';
            html += '<div id="processingBar" style="width:100%;height:6px;background:#e5e7eb;border-radius:3px;overflow:hidden;">';
            html += '<div id="processingProgress" style="width:0%;height:100%;background:#3b82f6;transition:width 0.3s;"></div>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // JavaScript
            html += '<script>';
            html += 'var pollInterval=null;';
            html += 'function confirmReverse(){';
            html += 'if(confirm("Are you sure you want to reverse this Item Fulfillment?\\n\\nThis will:\\n- Delete IF ' + ifTranid + '\\n- Restore pick task quantities\\n- Update batch status\\n- Send email notification")){';
            html += 'document.getElementById("processingOverlay").style.display="flex";';
            html += 'document.getElementById("reverseBtn").disabled=true;';
            html += 'document.getElementById("processingStatus").textContent="Submitting task...";';
            html += 'fetch("' + getSuiteletUrl('process_reverse_pick', {}) + '",{';
            html += 'method:"POST",';
            html += 'headers:{"Content-Type":"application/json"},';
            html += 'body:JSON.stringify({if_id:"' + ifId + '"})';
            html += '}).then(r=>r.json()).then(data=>{';
            html += 'if(data.success&&data.taskId){';
            html += 'document.getElementById("processingStatus").textContent="Task submitted. Processing...";';
            html += 'document.getElementById("processingProgress").style.width="10%";';
            html += 'pollTaskStatus(data.taskId);';
            html += '}else{';
            html += 'document.getElementById("processingOverlay").style.display="none";';
            html += 'alert("Error: "+(data.message||"Unknown error"));';
            html += 'document.getElementById("reverseBtn").disabled=false;';
            html += '}';
            html += '}).catch(e=>{';
            html += 'document.getElementById("processingOverlay").style.display="none";';
            html += 'alert("Error: "+e.message);';
            html += 'document.getElementById("reverseBtn").disabled=false;';
            html += '});';
            html += '}';
            html += '}';
            html += 'function pollTaskStatus(taskId){';
            html += 'console.log("Starting poll for task:",taskId);';
            html += 'pollInterval=setInterval(function(){';
            html += 'fetch("' + getSuiteletUrl('check_reverse_pick_status', {}) + '&task_id="+taskId)';
            html += '.then(r=>r.json()).then(data=>{';
            html += 'console.log("Poll response:",data);';
            html += 'if(data.success){';
            html += 'var pct=data.percentComplete||0;';
            html += 'if(data.status==="PENDING"){pct=10;document.getElementById("processingStatus").textContent="Waiting to start...";}';
            html += 'else if(data.status==="PROCESSING"){pct=Math.max(20,Math.min(90,pct));document.getElementById("processingStatus").textContent="Processing pick tasks...";}';
            html += 'document.getElementById("processingProgress").style.width=pct+"%";';
            html += 'if(data.isComplete||data.status==="COMPLETE"){';
            html += 'console.log("Task complete, showing success");';
            html += 'clearInterval(pollInterval);';
            html += 'document.getElementById("processingProgress").style.width="100%";';
            html += 'document.getElementById("processingProgress").style.background="#22c55e";';
            html += 'showSuccess();';
            html += '}else if(data.isFailed||data.status==="FAILED"){';
            html += 'console.log("Task failed");';
            html += 'clearInterval(pollInterval);';
            html += 'document.getElementById("processingProgress").style.background="#dc2626";';
            html += 'document.getElementById("processingIcon").textContent="❌";';
            html += 'document.getElementById("processingTitle").textContent="Process Failed";';
            html += 'document.getElementById("processingStatus").innerHTML="Task failed. <a href=\\"javascript:location.reload()\\">Refresh</a>";';
            html += '}';
            html += '}else{console.log("Poll error:",data.message);}';
            html += '}).catch(e=>{console.error("Poll fetch error:",e);});';
            html += '},3000);';
            html += '}';
            html += 'function showSuccess(){';
            html += 'document.getElementById("processingIcon").textContent="✅";';
            html += 'document.getElementById("processingTitle").textContent="Reverse Pick Complete";';
            html += 'document.getElementById("processingTitle").style.color="#16a34a";';
            html += 'document.getElementById("processingStatus").textContent="IF deleted and pick tasks updated.";';
            html += 'document.getElementById("processingBar").style.display="none";';
            html += 'setTimeout(function(){';
            html += 'document.getElementById("processingOverlay").innerHTML="<div style=\\"background:#fff;padding:30px 40px;border-radius:12px;text-align:center;min-width:280px;\\"><div style=\\"font-size:40px;margin-bottom:16px;\\">✅</div><div style=\\"font-size:16px;font-weight:600;color:#16a34a;margin-bottom:8px;\\">Reverse Pick Complete</div><div style=\\"font-size:13px;color:#64748b;margin-bottom:16px;\\">IF deleted and pick tasks updated successfully.</div><a href=\\"' + getSuiteletUrl('reverse_pick', {location_id: locationId, location_name: locationName}) + '\\" style=\\"display:inline-block;padding:12px 24px;background:#3b82f6;color:#fff;border-radius:8px;font-size:14px;font-weight:600;text-decoration:none;\\">← Back to Reverse Pick List</a></div>";';
            html += '},1000);';
            html += '}';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        /**
         * Process Reverse Pick - Trigger Map/Reduce script
         */
        function processReversePick(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});

            try {
                var body = JSON.parse(request.body);
                var ifId = body.if_id;
                var locationId = body.location_id || '';

                if (!ifId) {
                    response.write(JSON.stringify({success: false, message: 'IF ID required'}));
                    return;
                }

                // Trigger Map/Reduce script
                var mrTask = task.create({
                    taskType: task.TaskType.MAP_REDUCE,
                    scriptId: 'customscript_wms_reverse_pick_mr',
                    deploymentId: 'customdeploy_wms_reverse_pick_mr',
                    params: {
                        custscript_wrp_if_id: ifId
                    }
                });

                var taskId = mrTask.submit();
                log.audit('Reverse Pick MR Started', 'Task ID: ' + taskId + ', IF ID: ' + ifId);

                response.write(JSON.stringify({success: true, taskId: taskId}));
            } catch(e) {
                log.error('Process Reverse Pick Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        /**
         * Process Cancel Pick Tasks - Cancel selected tasks
         */
        function processCancelTasks(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});

            try {
                var body = JSON.parse(request.body);
                var taskIds = body.task_ids;

                if (!taskIds || taskIds.length === 0) {
                    response.write(JSON.stringify({success: false, message: 'No tasks selected'}));
                    return;
                }

                // Call utils function to cancel tasks
                var result = pickingUtils.cancelPickTasks(taskIds);

                response.write(JSON.stringify({
                    success: result.success > 0,
                    cancelled: result.success,
                    failed: result.failed,
                    errors: result.errors,
                    message: result.success + ' task(s) cancelled' + (result.failed > 0 ? ', ' + result.failed + ' failed' : '')
                }));

            } catch(e) {
                log.error('Process Cancel Tasks Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        /**
         * Check Map/Reduce task status
         */
        function checkMRStatus(response, params) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});

            try {
                var taskId = params.task_id;
                if (!taskId) {
                    response.write(JSON.stringify({success: false, message: 'Task ID required'}));
                    return;
                }

                var taskStatus = task.checkStatus({taskId: taskId});
                var status = String(taskStatus.status).toUpperCase();

                log.debug('MR Status Check', 'Task: ' + taskId + ', Status: ' + status + ', Raw: ' + JSON.stringify(taskStatus.status));

                // Map status to user-friendly text
                var statusMap = {
                    'PENDING': 'Pending',
                    'PROCESSING': 'Processing',
                    'COMPLETE': 'Complete',
                    'FAILED': 'Failed'
                };

                // Get percentage - handle both method and property access
                var pct = 0;
                try {
                    if (typeof taskStatus.getPercentageCompleted === 'function') {
                        pct = taskStatus.getPercentageCompleted();
                    } else if (taskStatus.percentComplete !== undefined) {
                        pct = taskStatus.percentComplete;
                    }
                } catch(pe) {
                    log.debug('Percent Error', pe.message);
                }

                var result = {
                    success: true,
                    status: status,
                    statusText: statusMap[status] || status,
                    isComplete: (status === 'COMPLETE'),
                    isFailed: (status === 'FAILED'),
                    percentComplete: pct
                };

                // Get stage info if available
                if (taskStatus.stage) {
                    result.stage = taskStatus.stage;
                }

                response.write(JSON.stringify(result));
            } catch(e) {
                log.error('Check MR Status Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        // Helper functions for Pick Task Report
        function getStatusText(status) {
            var statusMap = {
                '1': 'Pending',
                '2': 'Released',
                '3': 'Picked',
                '4': 'Partial',
                '5': 'Cancelled'
            };
            return statusMap[status] || 'Unknown';
        }

        function getStatusBgColor(status) {
            var colorMap = {
                '1': '#f1f5f9',
                '2': '#dbeafe',
                '3': '#dcfce7',
                '4': '#fef3c7',
                '5': '#fee2e2'
            };
            return colorMap[status] || '#f1f5f9';
        }

        function getStatusFgColor(status) {
            var colorMap = {
                '1': '#64748b',
                '2': '#1d4ed8',
                '3': '#16a34a',
                '4': '#d97706',
                '5': '#dc2626'
            };
            return colorMap[status] || '#64748b';
        }

        function truncateText(text, maxLen) {
            if (!text) return '';
            if (text.length <= maxLen) return text;
            return text.substring(0, maxLen) + '...';
        }

        /**
         * Escape JavaScript string
         */
        function escapeJs(str) {
            if (!str) return '';
            return str.replace(/'/g, "\\'").replace(/"/g, '\\"');
        }

        // ==================== HELPER FUNCTIONS ====================

        function getCustomersJson(response, params) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            var customers = [];
            try {
                var custSearch = search.create({
                    type: search.Type.CUSTOMER,
                    filters: [['isinactive', 'is', 'F']],
                    columns: [
                        search.createColumn({name: 'internalid'}),
                        search.createColumn({name: 'companyname', sort: search.Sort.ASC})
                    ]
                });
                var count = 0;
                custSearch.run().each(function(result) {
                    customers.push({
                        id: result.getValue('internalid'),
                        name: result.getValue('companyname') || 'Customer ' + result.getValue('internalid')
                    });
                    count++;
                    return count < 500;
                });
            } catch(e) {
                log.error('Error getting customers', e);
            }
            response.write(JSON.stringify(customers));
        }

        function getItemsJson(response, params) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            var items = [];
            try {
                var itemSearch = search.create({
                    type: search.Type.ITEM,
                    filters: [
                        ['isinactive', 'is', 'F'],
                        'AND',
                        ['type', 'anyof', 'InvtPart', 'Kit', 'Assembly']
                    ],
                    columns: [
                        search.createColumn({name: 'internalid'}),
                        search.createColumn({name: 'itemid', sort: search.Sort.ASC}),
                        search.createColumn({name: 'displayname'})
                    ]
                });
                var count = 0;
                itemSearch.run().each(function(result) {
                    items.push({
                        id: result.getValue('internalid'),
                        name: result.getValue('itemid') + (result.getValue('displayname') ? ' - ' + result.getValue('displayname') : '')
                    });
                    count++;
                    return count < 500;
                });
            } catch(e) {
                log.error('Error getting items', e);
            }
            response.write(JSON.stringify(items));
        }

        // ==================== SESSION MANAGEMENT ====================

        function getCache() {
            // Use PROTECTED scope to persist across HTTP requests
            return cache.getCache({name: CACHE_NAME, scope: cache.Scope.PROTECTED});
        }

        function getCacheKey(type, userId, extra) {
            return type + '_' + userId + (extra ? '_' + extra : '');
        }

        function setSession(key, value) {
            try {
                var pickingCache = getCache();
                var userId = runtime.getCurrentUser().id;
                pickingCache.put({
                    key: getCacheKey('session', userId, key),
                    value: JSON.stringify(value),
                    ttl: CACHE_TTL
                });
            } catch(e) {
                log.error('setSession error', e);
            }
        }

        function getSession(key) {
            try {
                var pickingCache = getCache();
                var userId = runtime.getCurrentUser().id;
                var data = pickingCache.get({key: getCacheKey('session', userId, key)});
                return data ? JSON.parse(data) : null;
            } catch(e) {
                log.error('getSession error', e);
                return null;
            }
        }

        function clearSession(key) {
            try {
                var pickingCache = getCache();
                var userId = runtime.getCurrentUser().id;
                pickingCache.remove({key: getCacheKey('session', userId, key)});
            } catch(e) {
                log.error('clearSession error', e);
            }
        }

        function getWMSSession(key) {
            try {
                var wmsCache = cache.getCache({name: 'WMS_CACHE', scope: cache.Scope.PROTECTED});
                var userId = runtime.getCurrentUser().id;
                var data = wmsCache.get({key: 'session_' + userId + '_' + key});
                return data ? JSON.parse(data) : null;
            } catch(e) {
                return null;
            }
        }

        /**
         * Get current location from params or session - CENTRALIZED LOCATION HANDLING
         */
        function getCurrentLocation(params) {
            var locationId = '';
            var locationName = '';

            // Priority 1: URL params
            if (params && params.location_id) {
                locationId = String(params.location_id);
                locationName = params.location_name ? String(params.location_name) : '';
            }

            // Priority 2: Picking location session
            if (!locationId) {
                var sessionLoc = getSession('picking_location');
                if (sessionLoc && sessionLoc.id) {
                    locationId = String(sessionLoc.id);
                    locationName = sessionLoc.name || '';
                }
            }

            // Priority 3: Picking filters session
            if (!locationId) {
                var filters = getSession('picking_filters');
                if (filters && filters.location_id) {
                    locationId = String(filters.location_id);
                    locationName = filters.location_name || '';
                }
            }

            // Priority 4: WMS shipping session
            if (!locationId) {
                var wmsLoc = getWMSSession('shipping_location');
                if (wmsLoc) {
                    locationId = String(wmsLoc.id || wmsLoc.locationId || '');
                    locationName = wmsLoc.name || wmsLoc.locationName || '';
                }
            }

            // Priority 5: Global WMS location (shared across all modules)
            if (!locationId) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationId = String(globalLoc.id);
                    locationName = globalLoc.name || '';
                    log.debug('Using Global Location', 'ID: ' + locationId + ', Name: ' + locationName);
                }
            }

            // Lookup name and settings if we have ID
            var usePickCarton = true;  // Default to true for backwards compatibility
            var useObBin = true;       // Default to true for backwards compatibility

            if (locationId) {
                try {
                    var locLookup = search.lookupFields({
                        type: search.Type.LOCATION,
                        id: locationId,
                        columns: ['name', 'custrecord_use_pick_carton', 'custrecord_use_ob_bin']
                    });
                    if (!locationName) {
                        locationName = locLookup.name || '';
                    }
                    // Check carton/OB bin settings (default true if field doesn't exist)
                    log.debug('Location Lookup Result', JSON.stringify(locLookup));
                    log.debug('Carton Field Value', 'Value: ' + locLookup.custrecord_use_pick_carton + ' | Type: ' + typeof locLookup.custrecord_use_pick_carton);
                    log.debug('OB Bin Field Value', 'Value: ' + locLookup.custrecord_use_ob_bin + ' | Type: ' + typeof locLookup.custrecord_use_ob_bin);

                    // If checkbox is true or 'T', enable feature. If false, 'F', or missing, disable it only when explicitly false
                    usePickCarton = locLookup.custrecord_use_pick_carton === true || locLookup.custrecord_use_pick_carton === 'T';
                    useObBin = locLookup.custrecord_use_ob_bin === true || locLookup.custrecord_use_ob_bin === 'T';

                    // If field doesn't exist (undefined), default to true for backwards compatibility
                    if (locLookup.custrecord_use_pick_carton === undefined) usePickCarton = true;
                    if (locLookup.custrecord_use_ob_bin === undefined) useObBin = true;

                    log.debug('Final Settings', 'usePickCarton: ' + usePickCarton + ' | useObBin: ' + useObBin);
                } catch(e) {
                    log.debug('Location lookup error', e.message);
                }
            }

            // Store in session for persistence
            if (locationId) {
                setSession('picking_location', {id: locationId, name: locationName, usePickCarton: usePickCarton, useObBin: useObBin});
                // Also set global location for cross-module persistence
                setGlobalLocation(locationId, locationName);
            }

            return {
                id: locationId,
                name: locationName || 'All Locations',
                usePickCarton: usePickCarton,
                useObBin: useObBin
            };
        }

        // ==================== URL HELPERS ====================

        function getSuiteletUrl(action, params) {
            var scriptUrl = url.resolveScript({
                scriptId: 'customscript_wms_new_picking_sl',
                deploymentId: 'customdeploy_wms_new_picking_sl'
            });
            var urlParams = 'action=' + action;
            if (params) {
                for (var key in params) {
                    urlParams += '&' + key + '=' + encodeURIComponent(params[key]);
                }
            }
            return scriptUrl + '&' + urlParams;
        }

        function getWMSSuiteletUrl(action) {
            return url.resolveScript({
                scriptId: 'customscript_wms_suitelet',
                deploymentId: 'customdeploy_wms_suitelet',
                params: {action: action}
            });
        }

        function getWMSHomeUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_suitelet',
                deploymentId: 'customdeploy_wms_suitelet'
            });
        }

        function getInventorySuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_inventory_sl',
                deploymentId: 'customdeploy_wms_inventory_sl'
            });
        }

        function getShippingSuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_shipping_sl',
                deploymentId: 'customdeploy_wms_shipping_sl'
            });
        }

        function getReturnSuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_return_sl',
                deploymentId: 'customdeploy_wms_return_sl'
            });
        }

        function getPackingSuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_packing_sl',
                deploymentId: 'customdeploy_wms_packing_sl'
            });
        }

        // ==================== HTML TEMPLATES ====================

        function getHeader(title, showBack) {
            var currentUser = runtime.getCurrentUser();
            var html = '<!DOCTYPE html><html><head>';
            html += '<meta charset="UTF-8">';
            html += '<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">';
            html += '<title>WMS - ' + title + '</title>';
            html += '<style>' + getStyles() + '</style>';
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
            html += '<a href="' + getWMSSuiteletUrl('dashboard') + '" class="nav-menu-item"><span class="nav-item-icon">🏠</span><span class="nav-item-text">Home</span></a>';
            html += '<a href="' + getWMSSuiteletUrl('receiving') + '" class="nav-menu-item"><span class="nav-item-icon">📦</span><span class="nav-item-text">Receiving</span></a>';
            html += '<a href="' + getWMSSuiteletUrl('quality') + '" class="nav-menu-item"><span class="nav-item-icon">✅</span><span class="nav-item-text">Quality</span></a>';
            html += '<a href="' + getSuiteletUrl('landing') + '" class="nav-menu-item active"><span class="nav-item-icon">📋</span><span class="nav-item-text">Picking</span></a>';
            html += '<a href="' + getPackingSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📦</span><span class="nav-item-text">Packing</span></a>';
            html += '<a href="' + getShippingSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">🚚</span><span class="nav-item-text">Shipping</span></a>';
            html += '<a href="' + getInventorySuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📊</span><span class="nav-item-text">Inventory</span></a>';
            html += '<a href="' + getReturnSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">↩️</span><span class="nav-item-text">Returns</span></a>';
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

        function getInitials(name) {
            if (!name) return '?';
            var parts = name.split(' ');
            if (parts.length >= 2) {
                return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
            }
            return name.substring(0, 2).toUpperCase();
        }

        function getStyles() {
            return '' +
            // Reset & Base
            '*{margin:0;padding:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent}' +
            'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f0f2f5;min-height:100vh}' +

            // Navigation
            '.top-nav{position:fixed;top:0;left:0;right:0;height:56px;background:#1a365d;display:flex;align-items:center;padding:0 16px;z-index:1000}' +
            '.nav-back{color:#fff;font-size:24px;text-decoration:none;width:40px;display:flex;align-items:center;justify-content:center}' +
            '.nav-title{color:#fff;font-size:18px;font-weight:600;flex:1;text-align:center}' +
            '.nav-spacer{width:40px}' +

            // Hamburger
            '.hamburger{width:40px;height:40px;background:none;border:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;cursor:pointer;padding:8px}' +
            '.hamburger span{display:block;width:22px;height:2px;background:#fff;border-radius:2px}' +

            // Overlay & Slide Menu
            '.nav-overlay{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.5);z-index:1999;opacity:0;visibility:hidden;transition:all .3s}' +
            '.nav-overlay.open{opacity:1;visibility:visible}' +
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
            '.nav-menu-item:active,.nav-menu-item.active{background:#f3f4f6}' +
            '.nav-item-icon{width:32px;font-size:20px}' +
            '.nav-item-text{flex:1;font-weight:500}' +
            '.nav-menu-footer{padding:16px 20px;border-top:1px solid #e5e7eb}' +
            '.nav-footer-text{color:#9ca3af;font-size:13px;text-align:center}' +

            // Main Content
            '.main-content{padding:72px 16px 100px;max-width:1200px;margin:0 auto}' +

            // Location Bar
            '.location-bar{background:#fff;border-radius:12px;padding:14px 16px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.location-info{display:flex;align-items:center;gap:10px}' +
            '.location-icon{font-size:20px}' +
            '.location-name{font-weight:600;color:#1a365d;font-size:15px}' +
            '.back-link{color:#2563eb;text-decoration:none;font-size:14px;font-weight:500}' +

            // Page Header
            '.page-header{margin-bottom:20px}' +
            '.page-header h1{font-size:24px;color:#1a365d;font-weight:700;margin-bottom:4px}' +
            '.page-header p{color:#6b7280;font-size:14px}' +

            // Form Cards
            '.form-card{background:#fff;border-radius:12px;margin-bottom:16px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.card-header{padding:14px 16px;background:#f8fafc;border-bottom:1px solid #e5e7eb;display:flex;align-items:center;gap:10px}' +
            '.card-icon{font-size:20px}' +
            '.card-title{font-size:16px;font-weight:600;color:#1a365d;flex:1}' +
            '.toggle-icon{font-size:20px;color:#6b7280;font-weight:400}' +
            '.collapsible .card-header{cursor:pointer}' +
            '.card-body{padding:16px}' +

            // Form Elements
            '.form-group{margin-bottom:16px}' +
            '.form-group:last-child{margin-bottom:0}' +
            '.form-row{display:flex;gap:12px}' +
            '.form-group.half{flex:1}' +
            '.form-label{display:block;font-size:14px;font-weight:500;color:#374151;margin-bottom:6px}' +
            '.required{color:#ef4444}' +
            '.form-control{width:100%;padding:12px 14px;border:1px solid #d1d5db;border-radius:8px;font-size:16px;color:#1a365d;background:#fff}' +
            '.form-control:focus{outline:none;border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.1)}' +
            'select.form-control[multiple]{height:100px}' +
            '.form-hint{font-size:12px;color:#6b7280;margin-top:4px}' +

            // Checkboxes
            '.checkbox-row{display:flex;flex-wrap:wrap;gap:16px}' +
            '.checkbox-item{display:flex;align-items:center;gap:10px;cursor:pointer;font-size:14px;color:#374151}' +
            '.checkbox-item.standalone{padding:8px 0}' +
            '.checkbox-item input[type="checkbox"]{width:20px;height:20px;accent-color:#2563eb}' +
            '.check-label{font-weight:500}' +

            // Stats Bar
            '.stats-bar{background:linear-gradient(135deg,#1a365d,#2c5282);border-radius:12px;padding:16px 12px;margin-bottom:16px;display:flex;justify-content:space-around;gap:8px}' +
            '.stat-item{text-align:center;flex:1;padding:8px;background:rgba(255,255,255,.1);border-radius:8px}' +
            '.stat-value{display:block;font-size:22px;font-weight:700;color:#fff}' +
            '.stat-label{font-size:11px;color:rgba(255,255,255,.8);text-transform:uppercase;letter-spacing:0.5px}' +

            // Select Bar with Page Jump
            '.select-bar{background:#fff;border-radius:12px;padding:12px 16px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.page-info{font-size:14px;color:#6b7280}' +
            '.page-jump{display:flex;align-items:center;gap:8px}' +
            '.page-label{font-size:14px;color:#6b7280}' +
            '.page-select{padding:6px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:14px;color:#1a365d;background:#fff}' +
            '.page-total{font-size:14px;color:#6b7280}' +

            // Results Table
            '.results-list{margin-bottom:80px}' +
            '.table-responsive{overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.08)}' +
            '.results-table{width:100%;background:#fff;border-collapse:collapse;min-width:600px}' +
            '.results-table thead{background:linear-gradient(135deg,#1a365d,#2c5282)}' +
            '.results-table th{padding:14px 12px;text-align:left;font-size:12px;font-weight:600;color:#fff;text-transform:uppercase;letter-spacing:0.5px}' +
            '.results-table td{padding:12px;border-bottom:1px solid #e5e7eb;font-size:13px;color:#374151;vertical-align:middle}' +
            '.results-table tbody tr:hover{background:#e0f2fe}' +
            '.so-group-odd{background:#fff}' +
            '.so-group-even{background:#f8fafc}' +
            '.so-first-row td{border-top:3px solid #1a365d}' +
            '.so-cell{position:relative}' +
            '.so-header-row{display:flex;align-items:center;gap:8px}' +
            '.so-checkbox{width:16px;height:16px;cursor:pointer;accent-color:#1a365d}' +
            '.so-info{display:flex;flex-direction:column}' +
            '.so-line-count{display:block;font-size:10px;color:#6b7280;font-weight:500;margin-top:2px}' +
            '.results-table a{color:#2563eb;text-decoration:none;font-weight:600}' +
            '.results-table a:hover{text-decoration:underline}' +
            '.col-check{width:44px;text-align:center}' +
            '.col-check input{width:18px;height:18px;cursor:pointer}' +
            '.col-sr{width:44px;text-align:center;font-weight:700;color:#64748b;font-size:12px}' +
            '.col-so{width:90px}' +
            '.col-customer{min-width:100px;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
            '.col-item{min-width:140px}' +
            '.item-text{display:block;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
            '.line-badge{display:inline-block;background:#e2e8f0;color:#475569;font-size:10px;font-weight:600;padding:2px 6px;border-radius:4px;margin-left:6px}' +
            '.col-qty{width:60px;text-align:center}' +
            '.col-date{width:90px;font-size:12px;font-weight:500}' +
            '.col-type{width:90px}' +
            '.qty-badge{background:linear-gradient(135deg,#1a365d,#2c5282);color:#fff;font-size:13px;font-weight:700;padding:6px 10px;border-radius:8px;display:inline-block;min-width:36px;text-align:center}' +
            '.serial-badge{background:#dbeafe;color:#1d4ed8;font-size:10px;font-weight:600;padding:4px 8px;border-radius:12px;margin-right:4px;display:inline-block}' +
            '.noninv-badge{background:#fef3c7;color:#b45309;font-size:10px;font-weight:600;padding:4px 8px;border-radius:12px;display:inline-block}' +
            '.inv-badge{background:#d1fae5;color:#047857;font-size:10px;font-weight:600;padding:4px 8px;border-radius:12px;display:inline-block}' +
            // Date color coding
            '.date-overdue{color:#dc2626;font-weight:700;background:#fef2f2;padding:4px 8px;border-radius:6px}' +
            '.date-today{color:#d97706;font-weight:700;background:#fffbeb;padding:4px 8px;border-radius:6px}' +
            '.date-soon{color:#0369a1;font-weight:600;background:#e0f2fe;padding:4px 8px;border-radius:6px}' +

            // Wave Configuration
            '.wave-config{background:#fff;border-radius:12px;padding:16px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.config-row{display:flex;gap:16px;flex-wrap:wrap}' +
            '.config-item{flex:1;min-width:140px}' +
            '.config-label{display:block;font-size:12px;font-weight:600;color:#64748b;text-transform:uppercase;margin-bottom:6px;letter-spacing:0.5px}' +
            '.config-select{width:100%;padding:12px 14px;border:2px solid #e2e8f0;border-radius:10px;font-size:15px;font-weight:500;color:#1a365d;background:#f8fafc;cursor:pointer;transition:all .2s}' +
            '.config-select:focus{outline:none;border-color:#2563eb;background:#fff;box-shadow:0 0 0 3px rgba(37,99,235,.1)}' +

            // Mobile Responsive
            '@media screen and (max-width:768px){' +
            '.main-content{padding:64px 8px 120px}' +
            '.stats-bar{flex-wrap:wrap;gap:8px;padding:12px}' +
            '.stat-item{flex:1;min-width:80px}' +
            '.stat-value{font-size:20px}' +
            '.select-bar{flex-direction:column;gap:10px;align-items:stretch}' +
            '.page-jump{justify-content:center}' +
            '.results-table{min-width:100%}' +
            '.results-table thead{display:none}' +
            '.results-table tr{display:block;margin-bottom:12px;background:#fff;border-radius:10px;box-shadow:0 2px 6px rgba(0,0,0,.08);border-left:4px solid #1a365d}' +
            '.results-table td{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-bottom:1px solid #f1f5f9}' +
            '.results-table td:before{content:attr(data-label);font-weight:600;color:#64748b;font-size:11px;text-transform:uppercase}' +
            '.results-table td:last-child{border-bottom:none}' +
            '.so-first-row{border-top:none}' +
            '.so-first-row td{border-top:none}' +
            '.so-group-even{background:#fff}' +
            '.col-check,.col-sr,.col-so,.col-customer,.col-item,.col-qty,.col-date,.col-type{width:100%;max-width:100%;text-align:right}' +
            '.item-text{max-width:none;white-space:normal}' +
            '.action-bar{flex-direction:column;padding:12px}' +
            '.action-bar .btn{width:100%}' +
            '.pagination{flex-wrap:wrap;gap:6px}' +
            '.btn-page{min-width:32px;padding:6px 10px}' +
            '.config-row{flex-direction:column;gap:12px}' +
            '.config-item{min-width:100%}' +
            '}' +

            // Pagination
            '.pagination{display:flex;justify-content:center;align-items:center;gap:6px;margin:20px 0;flex-wrap:wrap;padding:12px;background:#fff;border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.page-num{font-size:14px;color:#6b7280}' +
            '.page-ellipsis{color:#94a3b8;padding:0 2px}' +
            '.btn-page{min-width:40px;padding:10px 14px;font-size:14px;background:#f8fafc;color:#1a365d;border:1px solid #e2e8f0;border-radius:8px;font-weight:600}' +
            '.btn-page:hover{background:#e0f2fe;border-color:#2563eb}' +
            '.btn-page-active{background:linear-gradient(135deg,#1a365d,#2c5282);color:#fff;border-color:#1a365d}' +

            // Buttons
            '.btn{display:inline-flex;align-items:center;justify-content:center;padding:12px 20px;border-radius:10px;font-size:16px;font-weight:600;text-decoration:none;border:none;cursor:pointer;transition:all .2s}' +
            '.btn-primary{background:#2563eb;color:#fff}' +
            '.btn-primary:active{background:#1d4ed8}' +
            '.btn-primary.btn-disabled{background:#9ca3af;cursor:not-allowed;opacity:0.7}' +
            '.btn-secondary{background:#e5e7eb;color:#374151}' +
            '.btn-secondary:active{background:#d1d5db}' +
            '.btn-lg{padding:16px 32px;font-size:18px}' +
            '.btn-sm{padding:10px 16px;font-size:14px}' +

            // Action Bar
            '.action-bar{position:fixed;bottom:0;left:0;right:0;background:#fff;padding:12px 16px;box-shadow:0 -4px 16px rgba(0,0,0,.12);display:flex;gap:12px;justify-content:center;align-items:center;z-index:100;border-top:1px solid #e5e7eb}' +
            '.selected-count{font-size:14px;color:#1a365d;font-weight:600;background:#e0f2fe;padding:8px 16px;border-radius:20px}' +

            // Empty State
            '.empty-state{background:#fff;border-radius:12px;padding:48px 24px;text-align:center}' +
            '.empty-icon{font-size:48px;margin-bottom:12px}' +
            '.empty-state h2{font-size:20px;color:#1a365d;margin-bottom:8px}' +
            '.empty-state p{color:#6b7280;margin-bottom:20px}' +

            // Error Page
            '.error-page{text-align:center;padding:48px 24px}' +
            '.error-icon{font-size:48px;margin-bottom:16px}' +

            // Loading Page
            '.loading-container{background:#fff;border-radius:16px;padding:48px 24px;text-align:center;margin:40px auto;max-width:400px;box-shadow:0 4px 20px rgba(0,0,0,.1)}' +
            '.loading-spinner{width:60px;height:60px;border:4px solid #e5e7eb;border-top-color:#2563eb;border-radius:50%;animation:spin 1s linear infinite;margin:0 auto 24px}' +
            '@keyframes spin{to{transform:rotate(360deg)}}' +
            '.loading-container h2{color:#1a365d;font-size:22px;margin-bottom:8px}' +
            '.loading-subtitle{color:#6b7280;margin-bottom:24px}' +
            '.progress-container{margin:24px 0}' +
            '.progress-bar{height:8px;background:#e5e7eb;border-radius:4px;overflow:hidden}' +
            '.progress-fill{height:100%;background:linear-gradient(90deg,#2563eb,#3b82f6);border-radius:4px;transition:width .3s}' +
            '.progress-text{color:#6b7280;font-size:14px;margin-top:8px}' +
            '.loading-status{color:#1a365d;font-weight:500}' +

            // Batch Header
            '.batch-header{background:#fff;border-radius:12px;padding:16px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.batch-info{display:flex;align-items:center;gap:12px}' +
            '.batch-icon{font-size:28px}' +
            '.batch-details{display:flex;flex-direction:column}' +
            '.batch-number{font-size:18px;font-weight:700;color:#1a365d}' +
            '.batch-type{font-size:13px;color:#6b7280}' +
            '.batch-status{padding:6px 12px;border-radius:20px;font-size:12px;font-weight:600}' +
            '.batch-status.status-1{background:#dbeafe;color:#1d4ed8}' +
            '.batch-status.status-2{background:#fef3c7;color:#b45309}' +
            '.batch-status.status-3{background:#d1fae5;color:#047857}' +
            '.batch-status.status-102{background:#e0e7ff;color:#4338ca}' +

            // Order List (Picking Screen)
            '.order-list{display:flex;flex-direction:column;gap:12px;padding-bottom:80px}' +
            '.order-card{background:#fff;border-radius:12px;padding:16px;display:flex;align-items:center;text-decoration:none;box-shadow:0 2px 8px rgba(0,0,0,.06);border-left:4px solid #2563eb;transition:transform .2s}' +
            '.order-card:active{transform:scale(0.98)}' +
            '.order-card.complete{border-left-color:#10b981;background:#f0fdf4}' +
            '.order-main{flex:1}' +
            '.order-header{display:flex;align-items:center;gap:10px;margin-bottom:4px}' +
            '.order-number{font-size:16px;font-weight:700;color:#1a365d}' +
            '.order-status-badge{font-size:11px;padding:3px 8px;border-radius:12px;font-weight:600}' +
            '.order-status-badge.pending{background:#fef3c7;color:#b45309}' +
            '.order-status-badge.complete{background:#d1fae5;color:#047857}' +
            '.order-customer{font-size:14px;color:#374151;margin-bottom:2px}' +
            '.order-items{font-size:13px;color:#6b7280}' +
            '.order-arrow{width:40px;text-align:center}' +
            '.arrow-icon{font-size:20px;color:#9ca3af}' +
            '.check-icon{font-size:24px;color:#10b981}' +

            // Order Header Card
            '.order-header-card{background:linear-gradient(135deg,#1a365d,#2c5282);border-radius:12px;padding:20px;margin-bottom:16px;color:#fff}' +
            '.order-title{font-size:24px;font-weight:700;margin-bottom:4px}' +
            '.order-customer-name{font-size:14px;opacity:.8}' +

            // Pick Progress
            '.pick-progress{background:#fff;border-radius:12px;padding:16px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.pick-progress .progress-bar{height:10px;background:#e5e7eb;border-radius:5px;margin-bottom:8px}' +
            '.pick-progress .progress-fill{background:linear-gradient(90deg,#10b981,#34d399)}' +
            '.progress-label{font-size:14px;color:#6b7280;text-align:center}' +

            // Task List
            '.task-list{display:flex;flex-direction:column;gap:10px;padding-bottom:20px}' +
            '.task-card{background:#fff;border-radius:12px;padding:14px;display:flex;align-items:center;gap:12px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.task-card.picked{background:#f0fdf4;opacity:.7}' +
            '.task-number{width:32px;height:32px;background:#e0f2fe;color:#1d4ed8;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700}' +
            '.task-card.picked .task-number{background:#d1fae5;color:#047857}' +
            '.task-content{flex:1;min-width:0}' +
            '.task-item-name{font-size:15px;font-weight:600;color:#1a365d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
            '.task-item-desc{font-size:12px;color:#6b7280;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
            '.task-qty-row{display:flex;align-items:center;gap:8px;margin-top:4px}' +
            '.task-qty-label{font-size:12px;color:#6b7280}' +
            '.task-qty-value{font-size:16px;font-weight:700;color:#1a365d}' +
            '.task-status{display:flex;flex-direction:column;align-items:flex-end;gap:4px}' +
            '.btn-pick{background:#2563eb;color:#fff;border:none;padding:10px 20px;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer}' +
            '.picked-badge{background:#d1fae5;color:#047857;padding:4px 10px;border-radius:12px;font-size:12px;font-weight:600}' +
            '.picked-qty{font-size:14px;color:#6b7280}' +

            // Modal
            '.modal{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.5);z-index:2000;display:none;align-items:flex-end;justify-content:center}' +
            '.modal.open{display:flex}' +
            '.modal-content{background:#fff;border-radius:20px 20px 0 0;width:100%;max-width:500px;max-height:90vh;overflow-y:auto;animation:slideUp .3s}' +
            '@keyframes slideUp{from{transform:translateY(100%)}to{transform:translateY(0)}}' +
            '.modal-header{padding:20px;border-bottom:1px solid #e5e7eb;display:flex;justify-content:space-between;align-items:center}' +
            '.modal-header h3{font-size:18px;color:#1a365d;margin:0}' +
            '.modal-close{width:32px;height:32px;background:#f3f4f6;border:none;border-radius:50%;font-size:20px;cursor:pointer;display:flex;align-items:center;justify-content:center}' +
            '.modal-body{padding:20px}' +
            '.modal-footer{padding:16px 20px;border-top:1px solid #e5e7eb;display:flex;gap:12px;justify-content:flex-end}' +

            // Pick Fields
            '.pick-field{margin-bottom:20px}' +
            '.pick-field label{display:block;font-size:13px;font-weight:600;color:#64748b;text-transform:uppercase;margin-bottom:8px}' +
            '.bin-suggestion{background:#f0fdf4;border:2px solid #10b981;border-radius:10px;padding:14px;font-size:18px;font-weight:700;color:#047857;text-align:center}' +
            '.qty-input-row{display:flex;align-items:center;gap:12px;justify-content:center}' +
            '.qty-btn{width:48px;height:48px;border-radius:50%;border:2px solid #e5e7eb;background:#fff;font-size:24px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center}' +
            '.qty-btn:active{background:#f3f4f6}' +
            '.qty-input{width:100px;height:56px;border:2px solid #e5e7eb;border-radius:12px;font-size:28px;font-weight:700;text-align:center;color:#1a365d}' +
            '.qty-required{text-align:center;font-size:13px;color:#6b7280;margin-top:8px}' +

            // Serial Inputs
            '.serial-input-row{display:flex;gap:8px;margin-bottom:8px}' +
            '.serial-input{flex:1;padding:12px;border:2px solid #e5e7eb;border-radius:8px;font-size:16px}' +
            '.serial-input:focus{outline:none;border-color:#2563eb}' +
            '.btn-remove-serial{width:40px;background:#fee2e2;color:#dc2626;border:none;border-radius:8px;font-size:18px;cursor:pointer}' +

            // Success Page
            '.success-page{background:#fff;border-radius:16px;padding:48px 24px;text-align:center;margin:40px auto;max-width:400px;box-shadow:0 4px 20px rgba(0,0,0,.1)}' +
            '.success-icon{width:80px;height:80px;background:#d1fae5;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 24px;font-size:40px;color:#10b981}' +
            '.success-page h2{color:#1a365d;font-size:24px;margin-bottom:12px}' +
            '.success-page p{color:#6b7280;margin-bottom:24px}';
        }

        return {
            onRequest: onRequest
        };
    }
);