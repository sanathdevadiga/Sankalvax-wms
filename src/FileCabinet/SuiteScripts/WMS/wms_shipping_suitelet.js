/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 */
/**
 * WMS Shipping Suitelet
 * Script ID: customscript_wms_shipping_sl
 * Deploy ID: customdeploy_wms_shipping_sl
 */
define(['N/search', 'N/record', 'N/runtime', 'N/url', 'N/cache', 'N/log', 'N/email'],
    function(search, record, runtime, url, cache, log, email) {

        // Cache Configuration
        var CACHE_NAME = 'WMS_SHIPPING_CACHE';
        var GLOBAL_CACHE_NAME = 'WMS_GLOBAL'; // Shared across all WMS modules
        var CACHE_TTL = 28800; // 8 hours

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

        function onRequest(context) {
            var request = context.request;
            var response = context.response;
            var params = request.parameters;
            var action = params.action || 'location';

            try {
                log.debug('Shipping Suitelet', 'Action: ' + action + ', Method: ' + request.method);

                switch(action) {
                    case 'location':
                        renderLocationSelection(response);
                        break;
                    case 'change_location':
                        renderChangeLocation(response);
                        break;
                    case 'set_location':
                        setLocation(request, response);
                        break;
                    case 'dashboard':
                        renderShippingDashboard(response, params);
                        break;
                    case 'picking':
                        redirectToPicking(response);
                        break;
                    case 'packing':
                        renderPackingList(response, params);
                        break;
                    case 'pack_order':
                        if (request.method === 'GET') {
                            renderPackOrder(response, params);
                        } else {
                            processPackOrder(request, response);
                        }
                        break;
                    case 'ship':
                        renderShipList(response, params);
                        break;
                    case 'ship_task':
                        renderShipTask(response, params);
                        break;
                    case 'process_ship':
                        if (request.method === 'POST') {
                            processShipOrder(request, response);
                        } else {
                            response.write('<script>window.location.href="' + getSuiteletUrl('ship') + '";</script>');
                        }
                        break;
                    case 'labels':
                        renderLabelsPage(response, params);
                        break;
                    default:
                        renderLocationSelection(response);
                }
            } catch(e) {
                log.error('Shipping Suitelet Error', e);
                response.write('<html><body><h1>Error</h1><p>' + e.message + '</p>' +
                    '<a href="' + getWMSHomeUrl() + '">Back to WMS Home</a></body></html>');
            }
        }

        // ==================== SESSION MANAGEMENT ====================
        function getCache() {
            return cache.getCache({name: CACHE_NAME, scope: cache.Scope.PRIVATE});
        }

        function setSession(key, data) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            wmsCache.put({
                key: 'shipping_' + userId + '_' + key,
                value: JSON.stringify(data),
                ttl: CACHE_TTL
            });
        }

        function getSession(key) {
            try {
                var wmsCache = getCache();
                var userId = runtime.getCurrentUser().id;
                var data = wmsCache.get({key: 'shipping_' + userId + '_' + key});
                return data ? JSON.parse(data) : null;
            } catch(e) {
                return null;
            }
        }

        // ==================== LOCATION SELECTION ====================
        function renderLocationSelection(response) {
            // Check if global location exists - skip selection if so
            var globalLoc = getGlobalLocation();
            if (globalLoc && globalLoc.id) {
                setSession('shipping_location', {
                    id: globalLoc.id,
                    name: globalLoc.name,
                    timestamp: new Date().getTime()
                });
                log.debug('Shipping auto-selecting global location', 'ID: ' + globalLoc.id);
                response.write('<script>window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
                return;
            }

            var html = getHeader('Select Location', false);

            html += '<div class="location-page">';
            html += '<div class="page-title">';
            html += '<h1>Shipping</h1>';
            html += '<p>Select a warehouse location</p>';
            html += '</div>';

            html += '<div class="location-grid">';

            var locations = getLocations();
            locations.forEach(function(loc) {
                html += '<a href="' + getSuiteletUrl('set_location', {location_id: loc.id}) + '" class="location-card">';
                html += '<div class="location-icon">🏭</div>';
                html += '<div class="location-name">' + loc.name + '</div>';
                html += '</a>';
            });

            if (locations.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">📍</div>';
                html += '<div class="empty-text">No locations found</div>';
                html += '</div>';
            }

            html += '</div>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function renderChangeLocation(response) {
            // Show location selection with back button - don't auto-redirect
            var html = getHeader('Change Location', false);

            html += '<div class="location-page">';

            // Back button to return to dashboard with existing location
            html += '<div style="padding:16px 0;">';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" style="color:#3b82f6;text-decoration:none;font-size:14px;">← Back to Shipping</a>';
            html += '</div>';

            html += '<div class="page-title">';
            html += '<h1>Change Location</h1>';
            html += '<p>Select a new warehouse location</p>';
            html += '</div>';

            html += '<div class="location-grid">';

            var locations = getLocations();
            locations.forEach(function(loc) {
                html += '<a href="' + getSuiteletUrl('set_location', {location_id: loc.id}) + '" class="location-card">';
                html += '<div class="location-icon">🏭</div>';
                html += '<div class="location-name">' + loc.name + '</div>';
                html += '</a>';
            });

            if (locations.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">📍</div>';
                html += '<div class="empty-text">No locations found</div>';
                html += '</div>';
            }

            html += '</div>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function setLocation(request, response) {
            var locationId = request.parameters.location_id;
            var locationName = '';

            try {
                var locRecord = record.load({type: 'location', id: locationId});
                locationName = locRecord.getValue('name');
            } catch(e) {
                log.error('Error loading location', e);
            }

            setSession('shipping_location', {
                id: locationId,
                name: locationName,
                timestamp: new Date().getTime()
            });

            setGlobalLocation(locationId, locationName);

            response.write('<script>window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
        }

        // ==================== SHIPPING DASHBOARD ====================
        function renderShippingDashboard(response, params) {
            var locationSession = getSession('shipping_location');

            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = { id: globalLoc.id, name: globalLoc.name };
                    setSession('shipping_location', locationSession);
                }
            }

            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Shipping', true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('change_location') + '" class="change-location-btn">Change</a>';
            html += '</div>';

            // Dashboard Stats
            var stats = getShippingStats(locationSession.id);
            html += '<div class="stats-section">';
            html += '<div class="stats-row">';
            html += '<div class="stat-card">';
            html += '<div class="stat-num">' + stats.pendingPick + '</div>';
            html += '<div class="stat-label">Pending Pick</div>';
            html += '</div>';
            html += '<div class="stat-card">';
            html += '<div class="stat-num">' + stats.pendingPack + '</div>';
            html += '<div class="stat-label">Pending Pack</div>';
            html += '</div>';
            html += '<div class="stat-card">';
            html += '<div class="stat-num">' + stats.readyToShip + '</div>';
            html += '<div class="stat-label">Ready to Ship</div>';
            html += '</div>';
            html += '<div class="stat-card">';
            html += '<div class="stat-num">' + stats.shippedToday + '</div>';
            html += '<div class="stat-label">Shipped Today</div>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // Action Modules
            html += '<div class="modules-section">';
            html += '<h2>Shipping Operations</h2>';
            html += '<div class="modules-grid">';

            // Picking Module
            html += '<a href="' + getPickingSuiteletUrl() + '" class="module-card active">';
            html += '<div class="module-icon">📋</div>';
            html += '<div class="module-name">Picking</div>';
            html += '<div class="module-desc">Pick items from bins</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Packing Module
            html += '<a href="' + getPackingSuiteletUrl() + '" class="module-card active">';
            html += '<div class="module-icon">📦</div>';
            html += '<div class="module-name">Packing</div>';
            html += '<div class="module-desc">Pack orders for shipping</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Ship Module
            html += '<a href="' + getSuiteletUrl('ship') + '" class="module-card active">';
            html += '<div class="module-icon">🚚</div>';
            html += '<div class="module-name">Ship</div>';
            html += '<div class="module-desc">Generate labels & ship</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Labels Module - Links to Labels Suitelet
            html += '<a href="' + getLabelsSuiteletUrl() + '" class="module-card active">';
            html += '<div class="module-icon">🏷️</div>';
            html += '<div class="module-name">Labels</div>';
            html += '<div class="module-desc">Print shipping labels</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            html += '</div>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== STATS ====================
        function getShippingStats(locationId) {
            var stats = {
                pendingPick: 0,
                pendingPack: 0,
                readyToShip: 0,
                shippedToday: 0
            };

            try {
                // Count pending fulfillments (Picked or Packed, not yet Shipped)
                var ffFilters = [
                    ['mainline', 'is', 'T'],
                    'AND',
                    ['status', 'anyof', ['ItemShip:A', 'ItemShip:B']] // Picked, Packed (not Shipped which is ItemShip:C)
                ];

                if (locationId) {
                    ffFilters.push('AND');
                    ffFilters.push(['location', 'anyof', locationId]);
                }

                var ffSearch = search.create({
                    type: search.Type.ITEM_FULFILLMENT,
                    filters: ffFilters,
                    columns: [
                        search.createColumn({name: 'internalid', summary: search.Summary.COUNT})
                    ]
                });

                ffSearch.run().each(function(result) {
                    stats.readyToShip = parseInt(result.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });

            } catch(e) {
                log.error('Error getting shipping stats', e);
            }

            return stats;
        }

        // ==================== PICKING REDIRECT ====================
        function redirectToPicking(response) {
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = { id: globalLoc.id, name: globalLoc.name };
                    setSession('shipping_location', locationSession);
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                    return;
                }
            }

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

        // ==================== PACKING ====================
        function renderPackingList(response, params) {
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = { id: globalLoc.id, name: globalLoc.name };
                    setSession('shipping_location', locationSession);
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                    return;
                }
            }

            var html = getHeader('Packing', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Orders Ready to Pack</h2>';

            var orders = getPackingOrders(locationSession.id);

            if (orders.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">📦</div>';
                html += '<div class="empty-text">No orders ready for packing</div>';
                html += '</div>';
            } else {
                html += '<div class="list-container">';
                orders.forEach(function(order) {
                    html += '<a href="' + getSuiteletUrl('pack_order', {order_id: order.id}) + '" class="list-item">';
                    html += '<div class="list-item-main">';
                    html += '<div class="list-item-title">' + order.tranId + '</div>';
                    html += '<div class="list-item-subtitle">' + order.customerName + '</div>';
                    html += '</div>';
                    html += '<div class="list-item-meta">';
                    html += '<div class="list-item-status status-progress">' + order.itemCount + ' items</div>';
                    html += '<div class="list-item-date">' + order.date + '</div>';
                    html += '</div>';
                    html += '</a>';
                });
                html += '</div>';
            }

            html += '</div>';
            html += getFooter();
            response.write(html);
        }

        function getPackingOrders(locationId) {
            var orders = [];
            try {
                var filters = [
                    ['mainline', 'is', 'T'],
                    'AND',
                    ['status', 'anyof', ['ItemShip:A']] // Picked status (not yet Packed or Shipped)
                ];

                if (locationId) {
                    filters.push('AND');
                    filters.push(['location', 'anyof', locationId]);
                }

                var orderSearch = search.create({
                    type: search.Type.ITEM_FULFILLMENT,
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'tranid'}),
                        search.createColumn({name: 'trandate', sort: search.Sort.DESC}),
                        search.createColumn({name: 'entity'}),
                        search.createColumn({name: 'item', summary: search.Summary.COUNT})
                    ]
                });

                orderSearch.run().each(function(result) {
                    orders.push({
                        id: result.id,
                        tranId: result.getValue('tranid'),
                        date: result.getValue('trandate'),
                        customerName: result.getText('entity') || '',
                        itemCount: result.getValue({name: 'item', summary: search.Summary.COUNT}) || 0
                    });
                    return orders.length < 50;
                });
            } catch(e) {
                log.error('Error getting packing orders', e);
            }
            return orders;
        }

        function renderPackOrder(response, params) {
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = { id: globalLoc.id, name: globalLoc.name };
                    setSession('shipping_location', locationSession);
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                    return;
                }
            }

            var html = getHeader('Pack Order', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getPackingSuiteletUrl() + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Pack Order</h2>';
            html += '<p class="coming-soon-msg">This feature is under development.</p>';
            html += '<a href="' + getPackingSuiteletUrl() + '" class="btn btn-primary">Back to Packing List</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function processPackOrder(request, response) {
            response.write('<script>alert("Feature under development");window.location.href="' + getPackingSuiteletUrl() + '";</script>');
        }

        // ==================== SHIP ====================
        function renderShipList(response, params) {
            var locationSession = getSession('shipping_location');
            // Fallback to global location if local session not set
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = { id: globalLoc.id, name: globalLoc.name };
                    setSession('shipping_location', locationSession);
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                    return;
                }
            }

            var html = getHeader('Ship', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            // Filter tabs
            var filterStatus = params.status || '';
            html += '<div class="filter-tabs">';
            html += '<a href="' + getSuiteletUrl('ship') + '" class="filter-tab ' + (!filterStatus ? 'active' : '') + '">All</a>';
            html += '<a href="' + getSuiteletUrl('ship', {status: 'partial'}) + '" class="filter-tab ' + (filterStatus === 'partial' ? 'active' : '') + '">Partially Packed</a>';
            html += '<a href="' + getSuiteletUrl('ship', {status: 'packed'}) + '" class="filter-tab ' + (filterStatus === 'packed' ? 'active' : '') + '">Fully Packed</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Pick Tasks Ready to Ship</h2>';

            var pickTasks = getPackedPickTasks(locationSession.id, filterStatus);

            if (pickTasks.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">🚚</div>';
                html += '<div class="empty-text">No pick tasks ready for shipping</div>';
                html += '</div>';
            } else {
                html += '<div class="list-container">';
                pickTasks.forEach(function(task) {
                    var statusClass = task.status === '101' ? 'status-completed' : 'status-progress';
                    var statusText = task.status === '101' ? 'Packed Fully' : 'Partially Packed';

                    html += '<a href="' + getSuiteletUrl('ship_task', {task_id: task.id}) + '" class="list-item">';
                    html += '<div class="list-item-main">';
                    html += '<div class="list-item-title">Task #' + task.id + '</div>';
                    html += '<div class="list-item-subtitle">' + task.soNumber + ' - ' + task.customerName + '</div>';
                    html += '<div class="list-item-details">';
                    html += '<span>Batch: ' + task.batchNumber + '</span>';
                    html += '<span> | IFs: ' + task.ifCount + '</span>';
                    html += '</div>';
                    html += '</div>';
                    html += '<div class="list-item-meta">';
                    html += '<div class="list-item-status ' + statusClass + '">' + statusText + '</div>';
                    html += '<div class="list-item-ship-status">' + task.shipStatusText + '</div>';
                    html += '</div>';
                    html += '</a>';
                });
                html += '</div>';
            }

            html += '</div>';
            html += getFooter();
            response.write(html);
        }

        function getPackedPickTasks(locationId, filterStatus) {
            var pickTasks = [];
            var taskMap = {}; // To avoid duplicates

            log.debug('getPackedPickTasks START', 'locationId: ' + locationId + ', filterStatus: ' + filterStatus);

            try {
                // Build status filter
                var statusValues = [];
                if (!filterStatus) {
                    statusValues = ['101', '102']; // Packed Fully, Partially Packed
                } else if (filterStatus === 'packed') {
                    statusValues = ['101'];
                } else if (filterStatus === 'partial') {
                    statusValues = ['102'];
                }

                log.debug('Status filter values', JSON.stringify(statusValues));

                var filters = [
                    ['custrecord_wpt_status', 'anyof', statusValues],
                    'AND',
                    ['custrecord_wpt_if_list', 'isnotempty', '']
                ];

                if (locationId) {
                    filters.push('AND');
                    filters.push(['custrecord_wpt_location', 'anyof', locationId]);
                }

                log.debug('Search filters', JSON.stringify(filters));

                var taskSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'internalid'}),
                        search.createColumn({name: 'custrecord_wpt_status'}),
                        search.createColumn({name: 'custrecord_wpt_batch'}),
                        search.createColumn({name: 'custrecord_wpt_sales_order'}),
                        search.createColumn({name: 'custrecord_wpt_if_list'}),
                        search.createColumn({name: 'custrecord_wpt_ship_status'}),
                        search.createColumn({name: 'custrecord_wpb_batch_number', join: 'custrecord_wpt_batch'}),
                        search.createColumn({name: 'entity', join: 'custrecord_wpt_sales_order'}),
                        search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'})
                    ]
                });

                var searchResultCount = taskSearch.runPaged().count;
                log.debug('Search result count', searchResultCount);

                taskSearch.run().each(function(result) {
                    var taskId = result.getValue('internalid');
                    var taskStatus = result.getValue('custrecord_wpt_status');
                    var ifListVal = result.getValue('custrecord_wpt_if_list');

                    log.debug('Processing task', 'ID: ' + taskId + ', Status: ' + taskStatus + ', IF List: ' + ifListVal);

                    // Skip duplicates
                    if (taskMap[taskId]) {
                        return true;
                    }
                    taskMap[taskId] = true;

                    var ifList = result.getValue('custrecord_wpt_if_list');
                    var ifCount = 0;
                    if (ifList) {
                        // Handle both array (multiselect) and string formats
                        if (Array.isArray(ifList)) {
                            ifCount = ifList.length;
                        } else if (typeof ifList === 'string') {
                            ifCount = ifList.split(',').length;
                        }
                    }

                    var shipStatus = result.getValue('custrecord_wpt_ship_status') || '1';
                    var shipStatusText = 'Pending';
                    if (shipStatus === '2') shipStatusText = 'Partial Shipped';
                    if (shipStatus === '3') shipStatusText = 'Completed';

                    pickTasks.push({
                        id: taskId,
                        status: result.getValue('custrecord_wpt_status'),
                        batchId: result.getValue('custrecord_wpt_batch'),
                        batchNumber: result.getValue({name: 'custrecord_wpb_batch_number', join: 'custrecord_wpt_batch'}) || '',
                        soId: result.getValue('custrecord_wpt_sales_order'),
                        soNumber: result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'}) || '',
                        customerName: result.getText({name: 'entity', join: 'custrecord_wpt_sales_order'}) || '',
                        ifList: ifList,
                        ifCount: ifCount,
                        shipStatus: shipStatus,
                        shipStatusText: shipStatusText
                    });

                    return pickTasks.length < 100;
                });

                log.debug('getPackedPickTasks COMPLETE', 'Found ' + pickTasks.length + ' tasks');
            } catch(e) {
                log.error('Error getting packed pick tasks', e);
            }

            return pickTasks;
        }

        function renderShipTask(response, params) {
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = { id: globalLoc.id, name: globalLoc.name };
                    setSession('shipping_location', locationSession);
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                    return;
                }
            }

            var taskId = params.task_id;
            if (!taskId) {
                response.write('<script>alert("No task ID provided");window.location.href="' + getSuiteletUrl('ship') + '";</script>');
                return;
            }

            // Get pick task details
            var taskDetails = getPickTaskDetails(taskId);
            if (!taskDetails) {
                response.write('<script>alert("Task not found");window.location.href="' + getSuiteletUrl('ship') + '";</script>');
                return;
            }

            var html = getHeader('Ship Task #' + taskId, true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('ship') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            // Task Summary Card
            html += '<div class="task-summary-card">';
            html += '<div class="task-header">';
            html += '<div class="task-title">Pick Task #' + taskId + '</div>';
            var statusClass = taskDetails.status === '101' ? 'status-completed' : 'status-progress';
            var statusText = taskDetails.status === '101' ? 'Packed Fully' : 'Partially Packed';
            html += '<div class="task-status ' + statusClass + '">' + statusText + '</div>';
            html += '</div>';
            html += '<div class="task-info-grid">';
            html += '<div class="task-info-item"><span class="info-label">SO Number:</span><span class="info-value">' + taskDetails.soNumber + '</span></div>';
            html += '<div class="task-info-item"><span class="info-label">Customer:</span><span class="info-value">' + taskDetails.customerName + '</span></div>';
            html += '<div class="task-info-item"><span class="info-label">Batch:</span><span class="info-value">' + taskDetails.batchNumber + '</span></div>';
            html += '<div class="task-info-item"><span class="info-label">Ship Status:</span><span class="info-value">' + taskDetails.shipStatusText + '</span></div>';
            html += '</div>';
            html += '</div>';

            // Item Fulfillments Section
            html += '<div class="content-section">';
            html += '<h2>Item Fulfillments (' + taskDetails.fulfillments.length + ')</h2>';

            if (taskDetails.fulfillments.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">📦</div>';
                html += '<div class="empty-text">No packed fulfillments found</div>';
                html += '</div>';
            } else {
                html += '<form id="shipForm" method="POST" action="' + getSuiteletUrl('process_ship') + '">';
                html += '<input type="hidden" name="task_id" value="' + taskId + '">';

                html += '<div class="if-list">';
                taskDetails.fulfillments.forEach(function(ff) {
                    // Determine status: A=Picked, B=Packed, C=Shipped
                    var isShipped = ff.shipStatus === 'C';
                    var isPacked = ff.shipStatus === 'B';
                    var isPicked = ff.shipStatus === 'A' || (!isShipped && !isPacked);

                    var ffStatusClass = 'status-pending';
                    var ffStatusText = ff.statusText || 'Picked';
                    if (isShipped) {
                        ffStatusClass = 'status-completed';
                        ffStatusText = 'Shipped';
                    } else if (isPacked) {
                        ffStatusClass = 'status-progress';
                        ffStatusText = 'Packed';
                    } else {
                        ffStatusClass = 'status-pending';
                        ffStatusText = 'Picked';
                    }

                    var cardClass = isShipped ? 'shipped' : (isPicked ? 'picked' : '');
                    html += '<div class="if-card ' + cardClass + '">';
                    html += '<div class="if-header">';
                    // Only show checkbox for Packed status (can ship)
                    if (isPacked) {
                        html += '<input type="checkbox" name="if_ids" value="' + ff.id + '" class="if-checkbox">';
                    }
                    html += '<div class="if-title">' + ff.tranId + '</div>';
                    html += '<div class="if-status ' + ffStatusClass + '">' + ffStatusText + '</div>';
                    html += '</div>';
                    html += '<div class="if-details">';
                    html += '<div class="if-detail-row"><span>Date:</span><span>' + ff.date + '</span></div>';
                    html += '<div class="if-detail-row"><span>Items:</span><span>' + ff.itemCount + '</span></div>';
                    html += '<div class="if-detail-row"><span>Total Qty:</span><span>' + ff.totalQty + '</span></div>';
                    html += '</div>';

                    // Show items
                    if (ff.items && ff.items.length > 0) {
                        html += '<div class="if-items">';
                        html += '<div class="if-items-header">Items:</div>';
                        ff.items.forEach(function(item) {
                            html += '<div class="if-item-row">';
                            html += '<span class="item-name">' + item.name + '</span>';
                            html += '<span class="item-qty">Qty: ' + item.qty + '</span>';
                            html += '</div>';
                        });
                        html += '</div>';
                    }
                    html += '</div>';
                });
                html += '</div>';

                // Action buttons - only show if there are Packed IFs that can be shipped
                var hasPacked = taskDetails.fulfillments.some(function(ff) { return ff.shipStatus === 'B'; });
                if (hasPacked) {
                    html += '<div class="action-bar">';
                    html += '<button type="button" class="btn btn-outline" onclick="selectAll()">Select All</button>';
                    html += '<button type="submit" class="btn btn-primary">Mark as Shipped</button>';
                    html += '</div>';
                }

                html += '</form>';

                // JavaScript for select all
                html += '<script>';
                html += 'function selectAll() {';
                html += '  var checkboxes = document.querySelectorAll(".if-checkbox");';
                html += '  var allChecked = Array.from(checkboxes).every(function(cb) { return cb.checked; });';
                html += '  checkboxes.forEach(function(cb) { cb.checked = !allChecked; });';
                html += '}';
                html += '</script>';
            }

            html += '</div>';
            html += getFooter();
            response.write(html);
        }

        function getPickTaskDetails(taskId) {
            try {
                var taskRec = record.load({
                    type: 'customrecord_wms_pick_task',
                    id: taskId
                });

                var status = taskRec.getValue('custrecord_wpt_status');
                var batchId = taskRec.getValue('custrecord_wpt_batch');
                var soId = taskRec.getValue('custrecord_wpt_sales_order');
                var ifListValue = taskRec.getValue('custrecord_wpt_if_list');
                var shipStatus = taskRec.getValue('custrecord_wpt_ship_status') || '1';

                log.debug('getPickTaskDetails', 'Task ID: ' + taskId + ', IF List raw value: ' + JSON.stringify(ifListValue) + ', Type: ' + typeof ifListValue);

                // Get batch number
                var batchNumber = '';
                if (batchId) {
                    try {
                        var batchLookup = search.lookupFields({
                            type: 'customrecord_wms_pick_batch',
                            id: batchId,
                            columns: ['custrecord_wpb_batch_number']
                        });
                        batchNumber = batchLookup.custrecord_wpb_batch_number || '';
                    } catch(e) {}
                }

                // Get SO details
                var soNumber = '';
                var customerName = '';
                if (soId) {
                    try {
                        var soLookup = search.lookupFields({
                            type: search.Type.SALES_ORDER,
                            id: soId,
                            columns: ['tranid', 'entity']
                        });
                        soNumber = soLookup.tranid || '';
                        if (soLookup.entity && soLookup.entity.length > 0) {
                            customerName = soLookup.entity[0].text || '';
                        }
                    } catch(e) {}
                }

                var shipStatusText = 'Pending';
                if (shipStatus === '2') shipStatusText = 'Partial Shipped';
                if (shipStatus === '3') shipStatusText = 'Completed';

                // Get fulfillment details
                var fulfillments = [];
                if (ifListValue) {
                    // Handle both array (multiselect) and string formats
                    var ifIds = [];
                    if (Array.isArray(ifListValue)) {
                        ifIds = ifListValue.filter(function(id) { return id; });
                    } else if (typeof ifListValue === 'string') {
                        ifIds = ifListValue.split(',').map(function(id) { return id.trim(); }).filter(function(id) { return id; });
                    }

                    log.debug('IF IDs parsed', 'Count: ' + ifIds.length + ', IDs: ' + JSON.stringify(ifIds));

                    if (ifIds.length > 0) {
                        var ffMap = {};

                        // First search: Get mainline info (tranid, trandate, status)
                        var mainlineSearch = search.create({
                            type: search.Type.ITEM_FULFILLMENT,
                            filters: [
                                ['internalid', 'anyof', ifIds],
                                'AND',
                                ['mainline', 'is', 'T']
                            ],
                            columns: [
                                'internalid',
                                'tranid',
                                'trandate',
                                'status'
                            ]
                        });

                        mainlineSearch.run().each(function(result) {
                            var ffId = result.getValue('internalid');
                            var statusValue = result.getValue('status');
                            var statusText = result.getText('status');

                            log.debug('FF Status Raw', 'ID: ' + ffId + ', getValue: ' + statusValue + ', getText: ' + statusText);

                            // Determine ship status from both value and text
                            // Value format: ItemShip:A (Picked), ItemShip:B (Packed), ItemShip:C (Shipped)
                            // Text format: Picked, Packed, Shipped
                            var shipStatus = 'A'; // Default to Picked
                            var displayText = statusText || statusValue || '';

                            if (statusValue) {
                                // Check value format (ItemShip:X or just letter)
                                if (statusValue.indexOf(':C') >= 0 || statusValue === 'C') {
                                    shipStatus = 'C';
                                } else if (statusValue.indexOf(':B') >= 0 || statusValue === 'B') {
                                    shipStatus = 'B';
                                } else if (statusValue.indexOf(':A') >= 0 || statusValue === 'A') {
                                    shipStatus = 'A';
                                }
                            }

                            // Also check text format as fallback
                            if (shipStatus === 'A' && displayText) {
                                var lowerText = displayText.toLowerCase();
                                if (lowerText.indexOf('shipped') >= 0) {
                                    shipStatus = 'C';
                                } else if (lowerText.indexOf('packed') >= 0) {
                                    shipStatus = 'B';
                                }
                            }

                            ffMap[ffId] = {
                                id: ffId,
                                tranId: result.getValue('tranid'),
                                date: result.getValue('trandate'),
                                shipStatus: shipStatus,
                                statusText: displayText,
                                itemCount: 0,
                                totalQty: 0,
                                items: []
                            };
                            log.debug('FF mainline parsed', 'ID: ' + ffId + ', shipStatus: ' + shipStatus + ', displayText: ' + displayText);
                            return true;
                        });

                        // Second search: Get item details
                        var itemSearch = search.create({
                            type: search.Type.ITEM_FULFILLMENT,
                            filters: [
                                ['internalid', 'anyof', ifIds],
                                'AND',
                                ['mainline', 'is', 'F'],
                                'AND',
                                ['taxline', 'is', 'F']
                            ],
                            columns: [
                                'internalid',
                                'item',
                                'quantity'
                            ]
                        });

                        itemSearch.run().each(function(result) {
                            var ffId = result.getValue('internalid');
                            if (ffMap[ffId]) {
                                ffMap[ffId].items.push({
                                    name: result.getText('item') || '',
                                    qty: result.getValue('quantity') || 0
                                });
                                ffMap[ffId].itemCount++;
                                ffMap[ffId].totalQty += parseFloat(result.getValue('quantity')) || 0;
                            }
                            return true;
                        });

                        // Convert map to array
                        for (var ffId in ffMap) {
                            fulfillments.push(ffMap[ffId]);
                        }

                        log.debug('Fulfillments found', 'Count: ' + fulfillments.length);
                    }
                }

                return {
                    id: taskId,
                    status: status,
                    batchId: batchId,
                    batchNumber: batchNumber,
                    soId: soId,
                    soNumber: soNumber,
                    customerName: customerName,
                    shipStatus: shipStatus,
                    shipStatusText: shipStatusText,
                    fulfillments: fulfillments
                };
            } catch(e) {
                log.error('Error getting pick task details', e);
                return null;
            }
        }

        function processShipOrder(request, response) {
            try {
                var taskId = request.parameters.task_id;

                // For multiple checkboxes, we need to get all values
                // In HTML form POST, multiple checkboxes with same name come as separate values
                var ifIds = [];

                // Method 1: Check if it's already an array
                var ifIdsParam = request.parameters.if_ids;
                log.debug('processShipOrder', 'Raw if_ids param: ' + JSON.stringify(ifIdsParam) + ', Type: ' + typeof ifIdsParam);

                if (ifIdsParam) {
                    if (Array.isArray(ifIdsParam)) {
                        ifIds = ifIdsParam;
                    } else if (typeof ifIdsParam === 'string') {
                        // Could be comma-separated or single value
                        if (ifIdsParam.indexOf(',') >= 0) {
                            ifIds = ifIdsParam.split(',').map(function(id) { return id.trim(); });
                        } else {
                            ifIds = [ifIdsParam];
                        }
                    }
                }

                // Method 2: Parse body for multiple values (for form with multiple checkboxes)
                if (request.body) {
                    log.debug('Request body', request.body);
                    var bodyParams = request.body.split('&');
                    bodyParams.forEach(function(param) {
                        var parts = param.split('=');
                        if (parts[0] === 'if_ids' && parts[1]) {
                            var val = decodeURIComponent(parts[1]);
                            if (ifIds.indexOf(val) === -1) {
                                ifIds.push(val);
                            }
                        }
                    });
                }

                log.debug('processShipOrder', 'Final IF IDs: ' + JSON.stringify(ifIds) + ', Count: ' + ifIds.length);

                if (!taskId || ifIds.length === 0) {
                    response.write('<script>alert("Please select at least one fulfillment to ship");window.location.href="' + getSuiteletUrl('ship_task', {task_id: taskId}) + '";</script>');
                    return;
                }

                var results = markFulfillmentsAsShipped(ifIds, taskId);

                if (results.success > 0) {
                    response.write('<script>alert("' + results.success + ' fulfillment(s) marked as shipped");window.location.href="' + getSuiteletUrl('ship_task', {task_id: taskId}) + '";</script>');
                } else {
                    response.write('<script>alert("Error: ' + results.errors.join(', ') + '");window.location.href="' + getSuiteletUrl('ship_task', {task_id: taskId}) + '";</script>');
                }
            } catch(e) {
                log.error('Error processing ship order', e);
                response.write('<script>alert("Error: ' + e.message + '");window.location.href="' + getSuiteletUrl('ship') + '";</script>');
            }
        }

        function markFulfillmentsAsShipped(ifIds, taskId) {
            var results = { success: 0, failed: 0, errors: [] };

            // Get pick task details for notification
            var taskDetails = null;
            try {
                taskDetails = getPickTaskDetails(taskId);
            } catch(e) {}

            // Mark each fulfillment as shipped
            ifIds.forEach(function(ifId) {
                try {
                    // Use record.load and save with ignoreMandatoryFields to bypass tracking number validation
                    var ifRec = record.load({
                        type: record.Type.ITEM_FULFILLMENT,
                        id: ifId,
                        isDynamic: true
                    });

                    ifRec.setValue({
                        fieldId: 'shipstatus',
                        value: 'C' // Shipped
                    });

                    ifRec.save({
                        enableSourcing: false,
                        ignoreMandatoryFields: true
                    });

                    log.debug('IF marked as shipped', 'IF ID: ' + ifId);
                    results.success++;
                } catch(e) {
                    log.error('Error marking IF as shipped', 'IF ID: ' + ifId + ', Error: ' + e.message);
                    results.failed++;
                    results.errors.push('IF ' + ifId + ': ' + e.message);
                }
            });

            // Update pick task ship status
            if (results.success > 0 && taskId) {
                try {
                    var taskRec = record.load({
                        type: 'customrecord_wms_pick_task',
                        id: taskId
                    });

                    var ifListValue = taskRec.getValue('custrecord_wpt_if_list');
                    // Handle both array (multiselect) and string formats
                    var ifList = [];
                    if (ifListValue) {
                        if (Array.isArray(ifListValue)) {
                            ifList = ifListValue.filter(function(id) { return id; });
                        } else if (typeof ifListValue === 'string') {
                            ifList = ifListValue.split(',').map(function(id) { return id.trim(); }).filter(function(id) { return id; });
                        }
                    }

                    // Check how many IFs are now shipped
                    var shippedCount = 0;
                    var totalCount = ifList.length;

                    if (totalCount > 0) {
                        var checkSearch = search.create({
                            type: search.Type.ITEM_FULFILLMENT,
                            filters: [
                                ['internalid', 'anyof', ifList],
                                'AND',
                                ['mainline', 'is', 'T'],
                                'AND',
                                ['status', 'anyof', 'ItemShip:C'] // Shipped status
                            ],
                            columns: [
                                search.createColumn({name: 'internalid', summary: search.Summary.COUNT})
                            ]
                        });

                        checkSearch.run().each(function(result) {
                            shippedCount = parseInt(result.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                            return false;
                        });
                    }

                    // Determine new ship status
                    var newShipStatus = '1'; // Pending
                    if (shippedCount > 0 && shippedCount < totalCount) {
                        newShipStatus = '2'; // Partial Shipped
                    } else if (shippedCount >= totalCount && totalCount > 0) {
                        newShipStatus = '3'; // Completed
                    }

                    // Update pick task ship status
                    record.submitFields({
                        type: 'customrecord_wms_pick_task',
                        id: taskId,
                        values: {
                            'custrecord_wpt_ship_status': newShipStatus
                        }
                    });

                    // Send notifications
                    if (taskDetails) {
                        sendShippingNotification(taskDetails, ifIds, newShipStatus);
                    }

                } catch(e) {
                    log.error('Error updating pick task ship status', e);
                }
            }

            return results;
        }

        function sendShippingNotification(taskDetails, shippedIfIds, newShipStatus) {
            try {
                // Get sales rep from SO
                var salesRepId = null;
                var salesRepEmail = null;
                var salesRepName = '';
                var supervisorId = null;
                var supervisorEmail = null;

                if (taskDetails.soId) {
                    try {
                        // First get sales rep from SO
                        var soLookup = search.lookupFields({
                            type: search.Type.SALES_ORDER,
                            id: taskDetails.soId,
                            columns: ['salesrep']
                        });

                        if (soLookup.salesrep && soLookup.salesrep.length > 0) {
                            salesRepId = soLookup.salesrep[0].value;
                            salesRepName = soLookup.salesrep[0].text || '';

                            // Now get sales rep email and supervisor from employee record
                            if (salesRepId) {
                                try {
                                    var empLookup = search.lookupFields({
                                        type: search.Type.EMPLOYEE,
                                        id: salesRepId,
                                        columns: ['email', 'supervisor']
                                    });
                                    salesRepEmail = empLookup.email || null;
                                    if (empLookup.supervisor && empLookup.supervisor.length > 0) {
                                        supervisorId = empLookup.supervisor[0].value;

                                        // Get supervisor email
                                        if (supervisorId) {
                                            var supLookup = search.lookupFields({
                                                type: search.Type.EMPLOYEE,
                                                id: supervisorId,
                                                columns: ['email']
                                            });
                                            supervisorEmail = supLookup.email || null;
                                        }
                                    }
                                } catch(empErr) {
                                    log.debug('Could not get employee info', empErr.message);
                                }
                            }
                        }
                    } catch(e) {
                        log.debug('Could not get sales rep info', e.message);
                    }
                }

                // Get shipped IF details
                var shippedIFs = [];
                if (shippedIfIds && shippedIfIds.length > 0) {
                    try {
                        var ifSearch = search.create({
                            type: search.Type.ITEM_FULFILLMENT,
                            filters: [
                                ['internalid', 'anyof', shippedIfIds],
                                'AND',
                                ['mainline', 'is', 'T']
                            ],
                            columns: ['tranid', 'trandate', 'shipaddress']
                        });

                        ifSearch.run().each(function(result) {
                            shippedIFs.push({
                                id: result.id,
                                tranId: result.getValue('tranid'),
                                date: result.getValue('trandate'),
                                shipAddress: result.getValue('shipaddress') || ''
                            });
                            return true;
                        });
                    } catch(e) {
                        log.debug('Could not get IF details for email', e.message);
                    }
                }

                var statusText = 'Pending';
                var statusColor = '#f59e0b';
                if (newShipStatus === '2') {
                    statusText = 'Partially Shipped';
                    statusColor = '#3b82f6';
                } else if (newShipStatus === '3') {
                    statusText = 'Fully Shipped';
                    statusColor = '#10b981';
                }

                var currentUser = runtime.getCurrentUser();
                var shippedBy = currentUser.name || 'WMS User';
                var shippedDate = new Date().toLocaleDateString('en-US', {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                });

                var subject = '📦 Shipment Notification - ' + taskDetails.soNumber + ' - ' + statusText;

                // Build HTML email
                var body = '<!DOCTYPE html>';
                body += '<html><head><meta charset="UTF-8"></head>';
                body += '<body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background-color:#f5f5f5;">';
                body += '<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f5f5;padding:20px;">';
                body += '<tr><td align="center">';
                body += '<table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);">';

                // Header
                body += '<tr><td style="background:linear-gradient(135deg,#1a365d,#2c5282);padding:30px;text-align:center;">';
                body += '<h1 style="color:#ffffff;margin:0;font-size:24px;">📦 Shipment Notification</h1>';
                body += '<p style="color:rgba(255,255,255,0.8);margin:10px 0 0 0;font-size:14px;">WMS Shipping System</p>';
                body += '</td></tr>';

                // Status Banner
                body += '<tr><td style="background-color:' + statusColor + ';padding:15px;text-align:center;">';
                body += '<span style="color:#ffffff;font-size:18px;font-weight:bold;">' + statusText.toUpperCase() + '</span>';
                body += '</td></tr>';

                // Main Content
                body += '<tr><td style="padding:30px;">';

                // Greeting
                body += '<p style="color:#333;font-size:16px;margin:0 0 20px 0;">Hello' + (salesRepName ? ' ' + salesRepName : '') + ',</p>';
                body += '<p style="color:#666;font-size:14px;margin:0 0 25px 0;">A shipment has been processed for the following order:</p>';

                // Order Details Card
                body += '<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8fafc;border-radius:8px;padding:20px;margin-bottom:25px;">';
                body += '<tr><td>';
                body += '<h2 style="color:#1a365d;font-size:18px;margin:0 0 15px 0;border-bottom:2px solid #e2e8f0;padding-bottom:10px;">Order Details</h2>';
                body += '<table width="100%" cellpadding="5" cellspacing="0">';
                body += '<tr><td width="40%" style="color:#64748b;font-size:13px;">Sales Order:</td><td style="color:#1e293b;font-size:14px;font-weight:bold;">' + taskDetails.soNumber + '</td></tr>';
                body += '<tr><td style="color:#64748b;font-size:13px;">Customer:</td><td style="color:#1e293b;font-size:14px;font-weight:bold;">' + taskDetails.customerName + '</td></tr>';
                body += '<tr><td style="color:#64748b;font-size:13px;">Pick Task:</td><td style="color:#1e293b;font-size:14px;">#' + taskDetails.id + '</td></tr>';
                body += '<tr><td style="color:#64748b;font-size:13px;">Batch:</td><td style="color:#1e293b;font-size:14px;">' + (taskDetails.batchNumber || 'N/A') + '</td></tr>';
                body += '<tr><td style="color:#64748b;font-size:13px;">Shipped By:</td><td style="color:#1e293b;font-size:14px;">' + shippedBy + '</td></tr>';
                body += '<tr><td style="color:#64748b;font-size:13px;">Date/Time:</td><td style="color:#1e293b;font-size:14px;">' + shippedDate + '</td></tr>';
                body += '</table>';
                body += '</td></tr></table>';

                // Item Fulfillments Section
                if (shippedIFs.length > 0) {
                    body += '<h2 style="color:#1a365d;font-size:18px;margin:0 0 15px 0;">Shipped Fulfillments (' + shippedIFs.length + ')</h2>';
                    body += '<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">';
                    body += '<tr style="background-color:#1a365d;">';
                    body += '<th style="padding:12px;color:#ffffff;text-align:left;font-size:13px;">Fulfillment #</th>';
                    body += '<th style="padding:12px;color:#ffffff;text-align:left;font-size:13px;">Date</th>';
                    body += '<th style="padding:12px;color:#ffffff;text-align:left;font-size:13px;">Ship Address</th>';
                    body += '</tr>';

                    shippedIFs.forEach(function(ff, index) {
                        var bgColor = index % 2 === 0 ? '#ffffff' : '#f8fafc';
                        body += '<tr style="background-color:' + bgColor + ';">';
                        body += '<td style="padding:12px;color:#1e293b;font-size:14px;font-weight:600;">' + ff.tranId + '</td>';
                        body += '<td style="padding:12px;color:#64748b;font-size:14px;">' + ff.date + '</td>';
                        body += '<td style="padding:12px;color:#64748b;font-size:14px;">' + (ff.shipAddress || 'N/A') + '</td>';
                        body += '</tr>';
                    });

                    body += '</table>';
                }

                // Item Details from task
                if (taskDetails.fulfillments && taskDetails.fulfillments.length > 0) {
                    var shippedFFs = taskDetails.fulfillments.filter(function(ff) {
                        return shippedIfIds.indexOf(ff.id) >= 0 || shippedIfIds.indexOf(String(ff.id)) >= 0;
                    });

                    if (shippedFFs.length > 0 && shippedFFs[0].items && shippedFFs[0].items.length > 0) {
                        body += '<h2 style="color:#1a365d;font-size:18px;margin:25px 0 15px 0;">Items Shipped</h2>';
                        body += '<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">';
                        body += '<tr style="background-color:#1a365d;">';
                        body += '<th style="padding:12px;color:#ffffff;text-align:left;font-size:13px;">Item</th>';
                        body += '<th style="padding:12px;color:#ffffff;text-align:right;font-size:13px;">Quantity</th>';
                        body += '</tr>';

                        var itemIndex = 0;
                        shippedFFs.forEach(function(ff) {
                            if (ff.items) {
                                ff.items.forEach(function(item) {
                                    var bgColor = itemIndex % 2 === 0 ? '#ffffff' : '#f8fafc';
                                    body += '<tr style="background-color:' + bgColor + ';">';
                                    body += '<td style="padding:12px;color:#1e293b;font-size:14px;">' + item.name + '</td>';
                                    body += '<td style="padding:12px;color:#1e293b;font-size:14px;text-align:right;font-weight:600;">' + item.qty + '</td>';
                                    body += '</tr>';
                                    itemIndex++;
                                });
                            }
                        });

                        body += '</table>';
                    }
                }

                body += '</td></tr>';

                // Footer
                body += '<tr><td style="background-color:#f8fafc;padding:20px;text-align:center;border-top:1px solid #e2e8f0;">';
                body += '<p style="color:#64748b;font-size:12px;margin:0;">This is an automated notification from the WMS Shipping System.</p>';
                body += '<p style="color:#94a3b8;font-size:11px;margin:10px 0 0 0;">Please do not reply to this email.</p>';
                body += '</td></tr>';

                body += '</table>';
                body += '</td></tr></table>';
                body += '</body></html>';

                var recipients = [];
                if (salesRepEmail) recipients.push(salesRepEmail);
                if (supervisorEmail) recipients.push(supervisorEmail);

                // If no specific recipients, try to send to sales rep by ID
                if (recipients.length === 0 && salesRepId) {
                    recipients.push(salesRepId);
                }

                if (recipients.length > 0) {
                    try {
                        email.send({
                            author: runtime.getCurrentUser().id,
                            recipients: recipients,
                            subject: subject,
                            body: body
                        });
                        log.audit('Shipping Notification Sent', 'Recipients: ' + recipients.join(', ') + ', IFs: ' + shippedIfIds.join(', '));
                    } catch(emailError) {
                        log.error('Error sending shipping notification email', emailError);
                    }
                } else {
                    log.debug('No recipients for shipping notification', 'SO: ' + taskDetails.soNumber);
                }

            } catch(e) {
                log.error('Error sending shipping notification', e);
            }
        }

        // ==================== LABELS ====================
        function renderLabelsPage(response, params) {
            var locationSession = getSession('shipping_location');
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = { id: globalLoc.id, name: globalLoc.name };
                    setSession('shipping_location', locationSession);
                } else {
                    response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                    return;
                }
            }

            var html = getHeader('Labels', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Shipping Labels</h2>';
            html += '<p class="coming-soon-msg">This feature is under development.</p>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-primary">Back to Dashboard</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== HELPER FUNCTIONS ====================
        function getLocations() {
            var locations = [];
            try {
                search.create({
                    type: 'location',
                    filters: [['isinactive', 'is', 'F']],
                    columns: ['internalid', 'name']
                }).run().each(function(result) {
                    locations.push({
                        id: result.id,
                        name: result.getValue('name')
                    });
                    return true;
                });
            } catch(e) {
                log.error('Error getting locations', e);
            }
            return locations;
        }

        function getSuiteletUrl(action, params) {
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

        function getWMSHomeUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_suitelet',
                deploymentId: 'customdeploy_wms_suitelet'
            });
        }

        function getWMSSuiteletUrl(action) {
            return url.resolveScript({
                scriptId: 'customscript_wms_suitelet',
                deploymentId: 'customdeploy_wms_suitelet',
                params: {action: action}
            });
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

        function getInventorySuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_inventory_sl',
                deploymentId: 'customdeploy_wms_inventory_sl'
            });
        }

        function getReturnSuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_return_sl',
                deploymentId: 'customdeploy_wms_return_sl'
            });
        }

        function getLabelsSuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_labels_sl',
                deploymentId: 'customdeploy_wms_labels_sl'
            });
        }

        function getCurrentUser() {
            var user = runtime.getCurrentUser();
            return {
                id: user.id,
                name: user.name || 'User',
                role: user.role || ''
            };
        }

        function getInitials(name) {
            if (!name) return 'U';
            var parts = name.split(' ');
            if (parts.length >= 2) {
                return (parts[0][0] + parts[1][0]).toUpperCase();
            }
            return name.substring(0, 2).toUpperCase();
        }

        // ==================== HTML TEMPLATES ====================
        function getHeader(title, showNav) {
            var currentUser = getCurrentUser();

            var html = '<!DOCTYPE html>';
            html += '<html lang="en">';
            html += '<head>';
            html += '<meta charset="UTF-8">';
            html += '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">';
            html += '<title>' + title + ' - WMS</title>';
            html += '<style>';
            html += getStyles();
            html += '</style>';
            html += '</head>';
            html += '<body>';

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
            html += '<a href="' + getWMSHomeUrl() + '" class="nav-menu-item"><span class="nav-item-icon">🏠</span><span class="nav-item-text">Home</span></a>';
            html += '<a href="' + getWMSSuiteletUrl('receiving') + '" class="nav-menu-item"><span class="nav-item-icon">📦</span><span class="nav-item-text">Receiving</span></a>';
            html += '<a href="' + getWMSSuiteletUrl('quality') + '" class="nav-menu-item"><span class="nav-item-icon">✅</span><span class="nav-item-text">Quality</span></a>';
            html += '<a href="' + getPickingSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📋</span><span class="nav-item-text">Picking</span></a>';
            html += '<a href="' + getPackingSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📦</span><span class="nav-item-text">Packing</span></a>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="nav-menu-item active"><span class="nav-item-icon">🚚</span><span class="nav-item-text">Shipping</span></a>';
            html += '<a href="' + getInventorySuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📊</span><span class="nav-item-text">Inventory</span></a>';
            html += '<a href="' + getReturnSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">↩️</span><span class="nav-item-text">Returns</span></a>';
            html += '</div>';
            html += '<div class="nav-menu-footer">';
            html += '<div class="nav-footer-text">WMS v1.0</div>';
            html += '</div>';
            html += '</div>';

            if (showNav) {
                html += '<nav class="top-nav">';
                html += '<a href="' + getWMSHomeUrl() + '" class="nav-back">←</a>';
                html += '<span class="nav-title">' + title + '</span>';
                html += '<button class="hamburger" onclick="openNav()"><span></span><span></span><span></span></button>';
                html += '</nav>';
            }

            // Navigation JS
            html += '<script>';
            html += 'function openNav(){document.getElementById("navMenu").classList.add("open");document.getElementById("navOverlay").classList.add("open")}';
            html += 'function closeNav(){document.getElementById("navMenu").classList.remove("open");document.getElementById("navOverlay").classList.remove("open")}';
            html += '</script>';

            html += '<div class="container">';
            return html;
        }

        function getFooter() {
            var html = '</div>';
            html += '</body></html>';
            return html;
        }

        function getStyles() {
            return `
                * { box-sizing: border-box; margin: 0; padding: 0; }
                body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                    background: #f5f7fa;
                    min-height: 100vh;
                    padding-bottom: 20px;
                }
                .container { max-width: 600px; margin: 0 auto; padding: 16px; padding-top: 70px; }

                /* Navigation */
                .top-nav {
                    background: #1a365d;
                    color: white;
                    padding: 16px;
                    display: flex;
                    align-items: center;
                    position: fixed;
                    top: 0;
                    left: 0;
                    right: 0;
                    z-index: 100;
                    box-shadow: 0 2px 10px rgba(0,0,0,0.1);
                }
                .nav-back {
                    color: white;
                    text-decoration: none;
                    font-size: 24px;
                    width: 40px;
                }
                .nav-title { font-size: 18px; font-weight: 600; flex: 1; text-align: center; }
                .nav-spacer { width: 40px; }

                /* Hamburger Button */
                .hamburger {
                    width: 40px;
                    height: 40px;
                    background: none;
                    border: none;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    gap: 5px;
                    cursor: pointer;
                    padding: 8px;
                }
                .hamburger span {
                    display: block;
                    width: 22px;
                    height: 2px;
                    background: #fff;
                    border-radius: 2px;
                    transition: all 0.3s;
                }

                /* Nav Overlay */
                .nav-overlay {
                    position: fixed;
                    top: 0;
                    left: 0;
                    right: 0;
                    bottom: 0;
                    background: rgba(0,0,0,0.5);
                    z-index: 1999;
                    opacity: 0;
                    visibility: hidden;
                    transition: all 0.3s;
                }
                .nav-overlay.open { opacity: 1; visibility: visible; }

                /* Slide-out Menu */
                .nav-menu {
                    position: fixed;
                    top: 0;
                    right: -280px;
                    width: 280px;
                    height: 100%;
                    background: #fff;
                    z-index: 2000;
                    display: flex;
                    flex-direction: column;
                    transition: right 0.3s ease;
                    box-shadow: -4px 0 20px rgba(0,0,0,0.15);
                }
                .nav-menu.open { right: 0; }
                .nav-menu-header {
                    background: linear-gradient(135deg, #1a365d, #2c5282);
                    padding: 24px 16px;
                    display: flex;
                    align-items: center;
                    gap: 12px;
                }
                .menu-user-avatar {
                    width: 48px;
                    height: 48px;
                    border-radius: 50%;
                    background: rgba(255,255,255,0.2);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 18px;
                    font-weight: 600;
                    color: #fff;
                }
                .menu-user-info { flex: 1; }
                .menu-user-name { color: #fff; font-size: 16px; font-weight: 600; }
                .menu-user-role { color: rgba(255,255,255,0.7); font-size: 13px; }
                .nav-close {
                    width: 32px;
                    height: 32px;
                    background: rgba(255,255,255,0.1);
                    border: none;
                    border-radius: 50%;
                    color: #fff;
                    font-size: 18px;
                    cursor: pointer;
                }
                .nav-menu-items { flex: 1; padding: 16px 0; overflow-y: auto; }
                .nav-menu-item {
                    display: flex;
                    align-items: center;
                    padding: 14px 20px;
                    text-decoration: none;
                    color: #1a365d;
                    font-size: 16px;
                    transition: background 0.2s;
                }
                .nav-menu-item:active { background: #f3f4f6; }
                .nav-menu-item.active { background: #eff6ff; }
                .nav-item-icon { width: 32px; font-size: 20px; }
                .nav-item-text { flex: 1; font-weight: 500; }
                .nav-menu-footer { padding: 16px 20px; border-top: 1px solid #e5e7eb; }
                .nav-footer-text { color: #9ca3af; font-size: 13px; text-align: center; }

                /* Location Bar */
                .locked-location-bar {
                    background: white;
                    border-radius: 12px;
                    padding: 12px 16px;
                    margin-bottom: 16px;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                }
                .location-info { display: flex; align-items: center; gap: 8px; }
                .location-icon { font-size: 20px; }
                .location-text { font-weight: 600; color: #1e293b; }
                .change-location-btn {
                    color: #3b82f6;
                    text-decoration: none;
                    font-size: 14px;
                    font-weight: 500;
                }

                /* Stats Section */
                .stats-section { margin-bottom: 24px; }
                .stats-row {
                    display: grid;
                    grid-template-columns: repeat(2, 1fr);
                    gap: 12px;
                }
                .stat-card {
                    background: white;
                    border-radius: 12px;
                    padding: 16px;
                    text-align: center;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                }
                .stat-num {
                    font-size: 28px;
                    font-weight: 700;
                    color: #1e293b;
                }
                .stat-label {
                    font-size: 12px;
                    color: #64748b;
                    margin-top: 4px;
                }

                /* Modules Section */
                .modules-section h2 {
                    font-size: 16px;
                    color: #475569;
                    margin-bottom: 12px;
                }
                .modules-grid {
                    display: grid;
                    grid-template-columns: repeat(2, 1fr);
                    gap: 12px;
                }
                .module-card {
                    background: white;
                    border-radius: 16px;
                    padding: 20px 16px;
                    text-align: center;
                    text-decoration: none;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                    transition: transform 0.2s, box-shadow 0.2s;
                }
                .module-card.active:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 4px 16px rgba(0,0,0,0.1);
                }
                .module-icon { font-size: 32px; margin-bottom: 8px; }
                .module-name {
                    font-size: 14px;
                    font-weight: 600;
                    color: #1e293b;
                    margin-bottom: 4px;
                }
                .module-desc {
                    font-size: 11px;
                    color: #64748b;
                    margin-bottom: 8px;
                }
                .module-status {
                    font-size: 10px;
                    padding: 4px 8px;
                    border-radius: 12px;
                    display: inline-block;
                }
                .module-status.available {
                    background: #dcfce7;
                    color: #166534;
                }

                /* Location Selection */
                .location-page { padding: 20px 0; }
                .page-title {
                    text-align: center;
                    margin-bottom: 24px;
                }
                .page-title h1 {
                    font-size: 24px;
                    color: #1e293b;
                    margin-bottom: 8px;
                }
                .page-title p {
                    color: #64748b;
                    font-size: 14px;
                }
                .location-grid {
                    display: grid;
                    grid-template-columns: repeat(2, 1fr);
                    gap: 12px;
                }
                .location-card {
                    background: white;
                    border-radius: 16px;
                    padding: 24px 16px;
                    text-align: center;
                    text-decoration: none;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                    transition: transform 0.2s, box-shadow 0.2s;
                }
                .location-card:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 4px 16px rgba(0,0,0,0.1);
                }
                .location-card .location-icon { font-size: 36px; margin-bottom: 8px; }
                .location-card .location-name {
                    font-size: 14px;
                    font-weight: 600;
                    color: #1e293b;
                }

                /* Content Section */
                .content-section {
                    background: white;
                    border-radius: 16px;
                    padding: 24px;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                }
                .content-section h2 {
                    font-size: 18px;
                    color: #1e293b;
                    margin-bottom: 16px;
                }
                .coming-soon-msg {
                    color: #64748b;
                    margin-bottom: 20px;
                }

                /* Buttons */
                .btn {
                    display: inline-block;
                    padding: 12px 24px;
                    border-radius: 8px;
                    text-decoration: none;
                    font-weight: 600;
                    font-size: 14px;
                    transition: all 0.2s;
                }
                .btn-primary {
                    background: #1a365d;
                    color: white;
                }

                /* List Styles */
                .list-container { margin-top: 16px; }
                .list-item {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    background: #f8fafc;
                    border-radius: 12px;
                    padding: 16px;
                    margin-bottom: 12px;
                    text-decoration: none;
                    color: inherit;
                    transition: background 0.2s;
                }
                .list-item:hover { background: #f1f5f9; }
                .list-item-title {
                    font-weight: 600;
                    color: #1e293b;
                    margin-bottom: 4px;
                }
                .list-item-subtitle {
                    font-size: 13px;
                    color: #64748b;
                }
                .list-item-meta { text-align: right; }
                .list-item-status {
                    font-size: 11px;
                    padding: 4px 8px;
                    border-radius: 8px;
                    margin-bottom: 4px;
                    display: inline-block;
                }
                .status-pending { background: #fef3c7; color: #92400e; }
                .status-progress { background: #dbeafe; color: #1e40af; }
                .status-completed { background: #dcfce7; color: #166534; }
                .list-item-date {
                    font-size: 12px;
                    color: #94a3b8;
                }

                /* Empty State */
                .empty-state {
                    text-align: center;
                    padding: 40px 20px;
                }
                .empty-icon { font-size: 48px; margin-bottom: 12px; }
                .empty-text { color: #64748b; font-size: 14px; }

                /* Filter Tabs */
                .filter-tabs {
                    display: flex;
                    gap: 8px;
                    margin-bottom: 16px;
                    padding: 4px;
                    background: #f1f5f9;
                    border-radius: 10px;
                }
                .filter-tab {
                    flex: 1;
                    padding: 10px 12px;
                    text-align: center;
                    text-decoration: none;
                    color: #64748b;
                    font-size: 13px;
                    font-weight: 500;
                    border-radius: 8px;
                    transition: all 0.2s;
                }
                .filter-tab.active {
                    background: white;
                    color: #1e293b;
                    box-shadow: 0 1px 3px rgba(0,0,0,0.1);
                }

                /* List Item Details */
                .list-item-details {
                    font-size: 12px;
                    color: #94a3b8;
                    margin-top: 4px;
                }
                .list-item-ship-status {
                    font-size: 11px;
                    color: #64748b;
                    margin-top: 4px;
                }

                /* Task Summary Card */
                .task-summary-card {
                    background: white;
                    border-radius: 16px;
                    padding: 20px;
                    margin-bottom: 16px;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                }
                .task-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 16px;
                    padding-bottom: 12px;
                    border-bottom: 1px solid #e2e8f0;
                }
                .task-title {
                    font-size: 18px;
                    font-weight: 700;
                    color: #1e293b;
                }
                .task-status {
                    font-size: 12px;
                    padding: 6px 12px;
                    border-radius: 20px;
                    font-weight: 600;
                }
                .task-info-grid {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 12px;
                }
                .task-info-item {
                    display: flex;
                    flex-direction: column;
                    gap: 2px;
                }
                .info-label {
                    font-size: 11px;
                    color: #94a3b8;
                    text-transform: uppercase;
                    letter-spacing: 0.5px;
                }
                .info-value {
                    font-size: 14px;
                    font-weight: 600;
                    color: #1e293b;
                }

                /* IF List Styles */
                .if-list {
                    display: flex;
                    flex-direction: column;
                    gap: 12px;
                    margin-top: 16px;
                }
                .if-card {
                    background: #f8fafc;
                    border-radius: 12px;
                    padding: 16px;
                    border: 2px solid transparent;
                    transition: all 0.2s;
                }
                .if-card.shipped {
                    opacity: 0.7;
                    background: #f1f5f9;
                }
                .if-card.picked {
                    opacity: 0.8;
                    background: #fefce8;
                    border: 1px dashed #eab308;
                }
                .if-header {
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    margin-bottom: 12px;
                }
                .if-checkbox {
                    width: 22px;
                    height: 22px;
                    cursor: pointer;
                    accent-color: #1a365d;
                }
                .if-title {
                    flex: 1;
                    font-weight: 600;
                    font-size: 15px;
                    color: #1e293b;
                }
                .if-status {
                    font-size: 11px;
                    padding: 4px 10px;
                    border-radius: 12px;
                    font-weight: 500;
                }
                .if-details {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 8px;
                    margin-bottom: 12px;
                }
                .if-detail-row {
                    display: flex;
                    flex-direction: column;
                    gap: 2px;
                }
                .if-detail-row span:first-child {
                    font-size: 11px;
                    color: #94a3b8;
                }
                .if-detail-row span:last-child {
                    font-size: 13px;
                    font-weight: 600;
                    color: #475569;
                }
                .if-items {
                    background: #e2e8f0;
                    border-radius: 8px;
                    padding: 10px 12px;
                }
                .if-items-header {
                    font-size: 11px;
                    color: #64748b;
                    margin-bottom: 6px;
                    font-weight: 600;
                    text-transform: uppercase;
                }
                .if-item-row {
                    display: flex;
                    justify-content: space-between;
                    padding: 4px 0;
                    font-size: 13px;
                }
                .item-name {
                    color: #1e293b;
                    flex: 1;
                }
                .item-qty {
                    color: #64748b;
                    font-weight: 500;
                }

                /* Action Bar */
                .action-bar {
                    display: flex;
                    gap: 12px;
                    margin-top: 20px;
                    padding-top: 16px;
                    border-top: 1px solid #e2e8f0;
                }
                .btn-outline {
                    background: white;
                    border: 2px solid #e2e8f0;
                    color: #475569;
                    padding: 12px 20px;
                    border-radius: 8px;
                    font-weight: 600;
                    font-size: 14px;
                    cursor: pointer;
                    transition: all 0.2s;
                }
                .btn-outline:hover {
                    border-color: #1a365d;
                    color: #1a365d;
                }
                .action-bar .btn-primary {
                    flex: 1;
                    border: none;
                    cursor: pointer;
                }
            `;
        }

        return {
            onRequest: onRequest
        };
    });
