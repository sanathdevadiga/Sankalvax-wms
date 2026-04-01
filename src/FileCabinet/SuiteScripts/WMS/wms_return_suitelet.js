/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 */
/**
 * WMS Return Management Suitelet
 * Script ID: customscript_wms_return_sl
 * Deploy ID: customdeploy_wms_return_sl
 */
define(['N/search', 'N/record', 'N/runtime', 'N/url', 'N/cache', 'N/log'],
    function(search, record, runtime, url, cache, log) {

        // Cache Configuration
        var CACHE_NAME = 'WMS_RETURN_CACHE';
        var GLOBAL_CACHE_NAME = 'WMS_GLOBAL'; // Shared across all WMS modules
        var CACHE_TTL = 28800; // 8 hours

        // Global WMS Location - shared across all WMS modules
        function getGlobalLocation() {
            try {
                var globalCache = cache.getCache({name: GLOBAL_CACHE_NAME, scope: cache.Scope.PROTECTED});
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
                var globalCache = cache.getCache({name: GLOBAL_CACHE_NAME, scope: cache.Scope.PROTECTED});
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
                var globalCache = cache.getCache({name: GLOBAL_CACHE_NAME, scope: cache.Scope.PROTECTED});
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
            var action = params.action || 'location';

            try {
                log.debug('Return Suitelet', 'Action: ' + action + ', Method: ' + request.method);

                switch(action) {
                    case 'location':
                        renderLocationSelection(response);
                        break;
                    case 'set_location':
                        setLocation(request, response);
                        break;
                    case 'dashboard':
                        renderReturnDashboard(response, params);
                        break;
                    case 'create_rma':
                        if (request.method === 'GET') {
                            renderCreateRMA(response, params);
                        } else {
                            processCreateRMA(request, response);
                        }
                        break;
                    case 'rma_list':
                        renderRMAList(response, params);
                        break;
                    case 'receive_return':
                        if (request.method === 'GET') {
                            renderReceiveReturn(response, params);
                        } else {
                            processReceiveReturn(request, response);
                        }
                        break;
                    case 'inspect_return':
                        if (request.method === 'GET') {
                            renderInspectReturn(response, params);
                        } else {
                            processInspectReturn(request, response);
                        }
                        break;
                    case 'putaway_return':
                        if (request.method === 'GET') {
                            renderPutawayReturn(response, params);
                        } else {
                            processPutawayReturn(request, response);
                        }
                        break;
                    case 'rtv_list':
                        renderRTVList(response, params);
                        break;
                    case 'create_rtv':
                        if (request.method === 'GET') {
                            renderCreateRTV(response, params);
                        } else {
                            processCreateRTV(request, response);
                        }
                        break;
                    default:
                        renderLocationSelection(response);
                }
            } catch(e) {
                log.error('Return Suitelet Error', e);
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
                key: 'return_' + userId + '_' + key,
                value: JSON.stringify(data),
                ttl: CACHE_TTL
            });
        }

        function getSession(key) {
            try {
                var wmsCache = getCache();
                var userId = runtime.getCurrentUser().id;
                var data = wmsCache.get({key: 'return_' + userId + '_' + key});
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
                // Set return session from global location
                setSession('return_location', {
                    id: globalLoc.id,
                    name: globalLoc.name,
                    timestamp: new Date().getTime()
                });
                log.debug('Return auto-selecting global location', 'ID: ' + globalLoc.id);
                response.write('<script>window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
                return;
            }

            var html = getHeader('Select Location', false);

            html += '<div class="location-page">';
            html += '<div class="page-title">';
            html += '<h1>Return Management</h1>';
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

        function setLocation(request, response) {
            var locationId = request.parameters.location_id;
            var locationName = '';

            try {
                var locRecord = record.load({type: 'location', id: locationId});
                locationName = locRecord.getValue('name');
            } catch(e) {
                log.error('Error loading location', e);
            }

            // Save to session cache
            setSession('return_location', {
                id: locationId,
                name: locationName,
                timestamp: new Date().getTime()
            });

            // Also set global location for cross-module persistence
            setGlobalLocation(locationId, locationName);

            // Redirect to return dashboard
            response.write('<script>window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
        }

        // ==================== RETURN DASHBOARD ====================
        function renderReturnDashboard(response, params) {
            var locationSession = getSession('return_location');

            // If no module-specific session, try global location
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = {
                        id: globalLoc.id,
                        name: globalLoc.name
                    };
                    // Store in return session for persistence
                    setSession('return_location', locationSession);
                    log.debug('Return using global location', 'ID: ' + globalLoc.id);
                }
            }

            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Return Management', true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('location') + '" class="change-location-btn">Change</a>';
            html += '</div>';

            // Dashboard Stats
            var stats = getReturnStats(locationSession.id);
            html += '<div class="stats-section">';
            html += '<div class="stats-row">';
            html += '<div class="stat-card">';
            html += '<div class="stat-num">' + stats.pendingRMA + '</div>';
            html += '<div class="stat-label">Pending RMAs</div>';
            html += '</div>';
            html += '<div class="stat-card">';
            html += '<div class="stat-num">' + stats.awaitingReceipt + '</div>';
            html += '<div class="stat-label">Awaiting Receipt</div>';
            html += '</div>';
            html += '<div class="stat-card">';
            html += '<div class="stat-num">' + stats.awaitingInspection + '</div>';
            html += '<div class="stat-label">Awaiting Inspection</div>';
            html += '</div>';
            html += '<div class="stat-card">';
            html += '<div class="stat-num">' + stats.completedToday + '</div>';
            html += '<div class="stat-label">Completed Today</div>';
            html += '</div>';
            html += '</div>';
            html += '</div>';

            // Action Modules
            html += '<div class="modules-section">';
            html += '<h2>Return Operations</h2>';
            html += '<div class="modules-grid">';

            // Create RMA
            html += '<a href="' + getSuiteletUrl('create_rma') + '" class="module-card active">';
            html += '<div class="module-icon">📝</div>';
            html += '<div class="module-name">Create RMA</div>';
            html += '<div class="module-desc">Create new return authorization</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // RMA List
            html += '<a href="' + getSuiteletUrl('rma_list') + '" class="module-card active">';
            html += '<div class="module-icon">📋</div>';
            html += '<div class="module-name">RMA List</div>';
            html += '<div class="module-desc">View all return authorizations</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Receive Return
            html += '<a href="' + getSuiteletUrl('receive_return') + '" class="module-card active">';
            html += '<div class="module-icon">📦</div>';
            html += '<div class="module-name">Receive Return</div>';
            html += '<div class="module-desc">Receive returned items</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Inspect Return
            html += '<a href="' + getSuiteletUrl('inspect_return') + '" class="module-card active">';
            html += '<div class="module-icon">🔍</div>';
            html += '<div class="module-name">Inspect Return</div>';
            html += '<div class="module-desc">Quality inspection of returns</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Putaway Return
            html += '<a href="' + getSuiteletUrl('putaway_return') + '" class="module-card active">';
            html += '<div class="module-icon">📁</div>';
            html += '<div class="module-name">Putaway Return</div>';
            html += '<div class="module-desc">Put returned items to bin</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // RTV - Return to Vendor
            html += '<a href="' + getSuiteletUrl('rtv_list') + '" class="module-card active">';
            html += '<div class="module-icon">🚚</div>';
            html += '<div class="module-name">Return to Vendor</div>';
            html += '<div class="module-desc">Create and manage RTV</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            html += '</div>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== RETURN STATS ====================
        function getReturnStats(locationId) {
            var stats = {
                pendingRMA: 0,
                awaitingReceipt: 0,
                awaitingInspection: 0,
                completedToday: 0
            };

            try {
                // Count pending RMAs (Return Authorizations)
                var rmaFilters = [
                    ['mainline', 'is', 'T'],
                    'AND',
                    ['status', 'anyof', ['RtnAuth:A', 'RtnAuth:B']] // Pending Approval, Pending Receipt
                ];

                if (locationId) {
                    rmaFilters.push('AND');
                    rmaFilters.push(['location', 'anyof', locationId]);
                }

                var rmaSearch = search.create({
                    type: search.Type.RETURN_AUTHORIZATION,
                    filters: rmaFilters,
                    columns: [
                        search.createColumn({name: 'internalid', summary: search.Summary.COUNT})
                    ]
                });

                rmaSearch.run().each(function(result) {
                    stats.pendingRMA = parseInt(result.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });

                // Count RMAs awaiting receipt
                var receiptFilters = [
                    ['mainline', 'is', 'T'],
                    'AND',
                    ['status', 'anyof', ['RtnAuth:B']] // Pending Receipt
                ];

                if (locationId) {
                    receiptFilters.push('AND');
                    receiptFilters.push(['location', 'anyof', locationId]);
                }

                var receiptSearch = search.create({
                    type: search.Type.RETURN_AUTHORIZATION,
                    filters: receiptFilters,
                    columns: [
                        search.createColumn({name: 'internalid', summary: search.Summary.COUNT})
                    ]
                });

                receiptSearch.run().each(function(result) {
                    stats.awaitingReceipt = parseInt(result.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });

            } catch(e) {
                log.error('Error getting return stats', e);
            }

            return stats;
        }

        // ==================== PLACEHOLDER FUNCTIONS ====================
        function renderCreateRMA(response, params) {
            var locationSession = getSession('return_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Create RMA', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Create Return Authorization</h2>';
            html += '<p class="coming-soon-msg">This feature is under development.</p>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-primary">Back to Dashboard</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function processCreateRMA(request, response) {
            response.write('<script>alert("Feature under development");window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
        }

        function renderRMAList(response, params) {
            var locationSession = getSession('return_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('RMA List', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Return Authorization List</h2>';

            // Get RMAs for this location
            var rmas = getRMAList(locationSession.id);

            if (rmas.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">📋</div>';
                html += '<div class="empty-text">No return authorizations found</div>';
                html += '</div>';
            } else {
                html += '<div class="list-container">';
                rmas.forEach(function(rma) {
                    html += '<div class="list-item">';
                    html += '<div class="list-item-main">';
                    html += '<div class="list-item-title">' + rma.tranId + '</div>';
                    html += '<div class="list-item-subtitle">' + rma.customerName + '</div>';
                    html += '</div>';
                    html += '<div class="list-item-meta">';
                    html += '<div class="list-item-status ' + rma.statusClass + '">' + rma.statusText + '</div>';
                    html += '<div class="list-item-date">' + rma.date + '</div>';
                    html += '</div>';
                    html += '</div>';
                });
                html += '</div>';
            }

            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function getRMAList(locationId) {
            var rmas = [];

            try {
                var filters = [
                    ['mainline', 'is', 'T']
                ];

                if (locationId) {
                    filters.push('AND');
                    filters.push(['location', 'anyof', locationId]);
                }

                var rmaSearch = search.create({
                    type: search.Type.RETURN_AUTHORIZATION,
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'tranid'}),
                        search.createColumn({name: 'trandate', sort: search.Sort.DESC}),
                        search.createColumn({name: 'entity'}),
                        search.createColumn({name: 'status'}),
                        search.createColumn({name: 'statusref'})
                    ]
                });

                rmaSearch.run().each(function(result) {
                    var status = result.getValue('statusref') || '';
                    var statusText = result.getText('status') || '';
                    var statusClass = 'status-pending';

                    if (status.indexOf('closed') > -1 || status.indexOf('Closed') > -1) {
                        statusClass = 'status-completed';
                    } else if (status.indexOf('receipt') > -1 || status.indexOf('Receipt') > -1) {
                        statusClass = 'status-progress';
                    }

                    rmas.push({
                        id: result.id,
                        tranId: result.getValue('tranid'),
                        date: result.getValue('trandate'),
                        customerName: result.getText('entity') || '',
                        status: status,
                        statusText: statusText,
                        statusClass: statusClass
                    });

                    return rmas.length < 50;
                });
            } catch(e) {
                log.error('Error getting RMA list', e);
            }

            return rmas;
        }

        function renderReceiveReturn(response, params) {
            var locationSession = getSession('return_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Receive Return', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Receive Returned Items</h2>';
            html += '<p class="coming-soon-msg">This feature is under development.</p>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-primary">Back to Dashboard</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function processReceiveReturn(request, response) {
            response.write('<script>alert("Feature under development");window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
        }

        function renderInspectReturn(response, params) {
            var locationSession = getSession('return_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Inspect Return', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Inspect Returned Items</h2>';
            html += '<p class="coming-soon-msg">This feature is under development.</p>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-primary">Back to Dashboard</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function processInspectReturn(request, response) {
            response.write('<script>alert("Feature under development");window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
        }

        function renderPutawayReturn(response, params) {
            var locationSession = getSession('return_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Putaway Return', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Putaway Returned Items</h2>';
            html += '<p class="coming-soon-msg">This feature is under development.</p>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="btn btn-primary">Back to Dashboard</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function processPutawayReturn(request, response) {
            response.write('<script>alert("Feature under development");window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
        }

        // ==================== RTV (RETURN TO VENDOR) ====================
        function renderRTVList(response, params) {
            var locationSession = getSession('return_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Return to Vendor', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<div class="section-header" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">';
            html += '<h2>Return to Vendor</h2>';
            html += '<a href="' + getSuiteletUrl('create_rtv') + '" class="btn btn-primary" style="padding:8px 16px;font-size:13px;">+ Create RTV</a>';
            html += '</div>';

            // Get Vendor Return Authorizations
            var rtvs = getRTVList(locationSession.id);

            if (rtvs.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">🚚</div>';
                html += '<div class="empty-text">No vendor returns found</div>';
                html += '</div>';
            } else {
                html += '<div class="list-container">';
                rtvs.forEach(function(rtv) {
                    html += '<div class="list-item">';
                    html += '<div class="list-item-main">';
                    html += '<div class="list-item-title">' + rtv.tranId + '</div>';
                    html += '<div class="list-item-subtitle">' + rtv.vendorName + '</div>';
                    html += '</div>';
                    html += '<div class="list-item-meta">';
                    html += '<div class="list-item-status ' + rtv.statusClass + '">' + rtv.statusText + '</div>';
                    html += '<div class="list-item-date">' + rtv.date + '</div>';
                    html += '</div>';
                    html += '</div>';
                });
                html += '</div>';
            }

            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function getRTVList(locationId) {
            var rtvs = [];

            try {
                var filters = [
                    ['mainline', 'is', 'T'],
                    'AND',
                    ['type', 'anyof', 'VendAuth'] // Vendor Return Authorization
                ];

                if (locationId) {
                    filters.push('AND');
                    filters.push(['location', 'anyof', locationId]);
                }

                var rtvSearch = search.create({
                    type: search.Type.VENDOR_RETURN_AUTHORIZATION,
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'tranid'}),
                        search.createColumn({name: 'trandate', sort: search.Sort.DESC}),
                        search.createColumn({name: 'entity'}),
                        search.createColumn({name: 'status'}),
                        search.createColumn({name: 'statusref'})
                    ]
                });

                rtvSearch.run().each(function(result) {
                    var status = result.getValue('statusref') || '';
                    var statusText = result.getText('status') || '';
                    var statusClass = 'status-pending';

                    if (status.indexOf('closed') > -1 || status.indexOf('Closed') > -1) {
                        statusClass = 'status-completed';
                    } else if (status.indexOf('receipt') > -1 || status.indexOf('Receipt') > -1) {
                        statusClass = 'status-progress';
                    }

                    rtvs.push({
                        id: result.id,
                        tranId: result.getValue('tranid'),
                        date: result.getValue('trandate'),
                        vendorName: result.getText('entity') || '',
                        status: status,
                        statusText: statusText,
                        statusClass: statusClass
                    });

                    return rtvs.length < 50;
                });
            } catch(e) {
                log.error('Error getting RTV list', e);
            }

            return rtvs;
        }

        function renderCreateRTV(response, params) {
            var locationSession = getSession('return_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Create RTV', true);

            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('rtv_list') + '" class="change-location-btn">Back</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Create Vendor Return Authorization</h2>';
            html += '<p class="coming-soon-msg">This feature is under development.</p>';
            html += '<a href="' + getSuiteletUrl('rtv_list') + '" class="btn btn-primary">Back to RTV List</a>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        function processCreateRTV(request, response) {
            response.write('<script>alert("Feature under development");window.location.href="' + getSuiteletUrl('rtv_list') + '";</script>');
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

        function getInventorySuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_inventory_sl',
                deploymentId: 'customdeploy_wms_inventory_sl'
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
            html += '<a href="' + getWMSSuiteletUrl('shipping') + '" class="nav-menu-item"><span class="nav-item-icon">🚚</span><span class="nav-item-text">Shipping</span></a>';
            html += '<a href="' + getInventorySuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📊</span><span class="nav-item-text">Inventory</span></a>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="nav-menu-item active"><span class="nav-item-icon">↩️</span><span class="nav-item-text">Returns</span></a>';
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
            var html = '</div>'; // container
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
                .container { max-width: 600px; margin: 0 auto; padding: 16px; }

                /* Navigation */
                .top-nav {
                    background: #1a365d;
                    color: white;
                    padding: 16px;
                    display: flex;
                    align-items: center;
                    position: sticky;
                    top: 0;
                    z-index: 100;
                    box-shadow: 0 2px 10px rgba(0,0,0,0.1);
                }
                .nav-back {
                    color: white;
                    text-decoration: none;
                    font-size: 24px;
                    margin-right: 16px;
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
                .nav-overlay.open {
                    opacity: 1;
                    visibility: visible;
                }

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
                .module-card.disabled {
                    opacity: 0.6;
                    pointer-events: none;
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
                .module-status.coming-soon {
                    background: #fef3c7;
                    color: #92400e;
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
                    background: #f8fafc;
                    border-radius: 12px;
                    padding: 16px;
                    margin-bottom: 12px;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                }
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
            `;
        }

        return {
            onRequest: onRequest
        };
    });
