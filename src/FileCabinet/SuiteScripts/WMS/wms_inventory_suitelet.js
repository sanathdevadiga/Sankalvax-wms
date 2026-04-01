/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 */
/**
 * WMS Inventory Reports Suitelet
 * Script ID: customscript_wms_inventory_sl
 * Deploy ID: customdeploy_wms_inventory_sl
 */
define(['N/search', 'N/record', 'N/runtime', 'N/url', 'N/cache'],
    function(search, record, runtime, url, cache) {

        // Cache Configuration
        var CACHE_NAME = 'WMS_INV_CACHE';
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
                log.error('getGlobalLocation error', e.message);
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
                log.error('setGlobalLocation error', e.message);
            }
        }

        function clearGlobalLocation() {
            try {
                var globalCache = cache.getCache({name: GLOBAL_CACHE_NAME, scope: cache.Scope.PROTECTED});
                var userId = runtime.getCurrentUser().id;
                globalCache.remove({key: 'wms_location_' + userId});
            } catch(e) {
                log.error('clearGlobalLocation error', e.message);
            }
        }

        function onRequest(context) {
            var request = context.request;
            var response = context.response;
            var params = request.parameters;
            var action = params.action || 'location';

            try {
                if (request.method === 'GET') {
                    switch(action) {
                        case 'location':
                            renderLocationSelection(response);
                            break;
                        case 'set_location':
                            setLocation(request, response);
                            break;
                        case 'dashboard':
                            renderInventoryDashboard(response, params);
                            break;
                        case 'onhand':
                            renderOnHandReport(response, params);
                            break;
                        case 'serial':
                            renderSerialReport(response, params);
                            break;
                        case 'bin':
                            renderBinReport(response, params);
                            break;
                        case 'item_detail':
                            renderItemDetail(response, params);
                            break;
                        case 'bin_detail':
                            renderBinDetail(response, params);
                            break;
                        case 'qty_detail':
                            renderQtyDetail(response, params);
                            break;
                        case 'cycle':
                            renderCycleDashboard(response, params);
                            break;
                        case 'cycle_item_data':
                            getCycleItemData(response, params);
                            break;
                        case 'cycle_bin_data':
                            getCycleBinData(response, params);
                            break;
                        default:
                            renderLocationSelection(response);
                    }
                } else if (request.method === 'POST') {
                    var postAction = params.action || '';
                    switch(postAction) {
                        case 'cycle_save_count':
                            handleSaveCycleCount(request, response);
                            break;
                        case 'cycle_create_adjustment':
                            handleCreateAdjustment(request, response);
                            break;
                        case 'cycle_save_record':
                            handleSaveCycleRecord(request, response);
                            break;
                        case 'cycle_approve_record':
                            handleApproveCycleRecord(request, response);
                            break;
                        case 'cycle_reject_record':
                            handleRejectCycleRecord(request, response);
                            break;
                        case 'cycle_adjust_from_record':
                            handleAdjustFromRecord(request, response);
                            break;
                        case 'cycle_update_lines':
                            handleUpdateCCLines(request, response);
                            break;
                        case 'cycle_delete_record':
                            handleDeleteCycleRecord(request, response);
                            break;
                        default:
                            response.setHeader({name: 'Content-Type', value: 'application/json'});
                            response.write(JSON.stringify({success: false, message: 'Unknown action'}));
                    }
                }
            } catch(e) {
                log.error('Inventory Suitelet Error', e);
                response.write('<html><body><h1>Error</h1><p>' + e.message + '</p>' +
                    '<a href="' + getWMSHomeUrl() + '">Back to WMS Home</a></body></html>');
            }
        }

        // ==================== LOCATION SELECTION ====================
        function renderLocationSelection(response) {
            // Check if global location exists - skip selection if so
            var globalLoc = getGlobalLocation();
            if (globalLoc && globalLoc.id) {
                // Set inventory session from global location
                setSession('inventory_location', {
                    id: globalLoc.id,
                    name: globalLoc.name,
                    timestamp: new Date().getTime()
                });
                log.debug('Inventory auto-selecting global location', 'ID: ' + globalLoc.id);
                response.write('<script>window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
                return;
            }

            var html = getHeader('Select Location', false);

            html += '<div class="location-page">';
            html += '<div class="page-title">';
            html += '<h1>Inventory Reports</h1>';
            html += '<p>Select a warehouse location to view inventory</p>';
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
            setSession('inventory_location', {
                id: locationId,
                name: locationName,
                timestamp: new Date().getTime()
            });

            // Also set global location for cross-module persistence
            setGlobalLocation(locationId, locationName);

            // Redirect to inventory dashboard
            response.write('<script>window.location.href="' + getSuiteletUrl('dashboard') + '";</script>');
        }

        // ==================== INVENTORY DASHBOARD ====================
        function renderInventoryDashboard(response, params) {
            var locationSession = getSession('inventory_location');

            // If no module-specific session, try global location
            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = {
                        id: globalLoc.id,
                        name: globalLoc.name
                    };
                    // Store in inventory session for persistence
                    setSession('inventory_location', locationSession);
                    log.debug('Inventory using global location', 'ID: ' + globalLoc.id);
                }
            }

            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Inventory Dashboard', true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('location') + '" class="change-location-btn">Change</a>';
            html += '</div>';

            // Quick Stats (Clickable)
            var stats = getInventoryStats(locationSession.id);
            html += '<div class="stats-section">';
            html += '<div class="stats-row">';
            html += '<a href="' + getSuiteletUrl('onhand') + '" class="stat-card clickable">';
            html += '<div class="stat-num">' + stats.totalItems + '</div>';
            html += '<div class="stat-label">Total Items</div>';
            html += '</a>';
            html += '<a href="' + getSuiteletUrl('qty_detail') + '" class="stat-card clickable">';
            html += '<div class="stat-num">' + stats.totalQty + '</div>';
            html += '<div class="stat-label">Total Qty</div>';
            html += '</a>';
            html += '<a href="' + getSuiteletUrl('serial') + '" class="stat-card clickable">';
            html += '<div class="stat-num">' + stats.totalSerials + '</div>';
            html += '<div class="stat-label">Serial Items</div>';
            html += '</a>';
            html += '<a href="' + getSuiteletUrl('bin') + '" class="stat-card clickable">';
            html += '<div class="stat-num">' + stats.totalBins + '</div>';
            html += '<div class="stat-label">Active Bins</div>';
            html += '</a>';
            html += '</div>';
            html += '</div>';

            // Report Modules
            html += '<div class="modules-section">';
            html += '<h2>Select Report</h2>';
            html += '<div class="modules-grid">';

            // On-Hand Report
            html += '<a href="' + getSuiteletUrl('onhand') + '" class="module-card active">';
            html += '<div class="module-icon">📦</div>';
            html += '<div class="module-name">On-Hand</div>';
            html += '<div class="module-desc">View available inventory</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Serial Number Report
            html += '<a href="' + getSuiteletUrl('serial') + '" class="module-card active">';
            html += '<div class="module-icon">🔢</div>';
            html += '<div class="module-name">Serials</div>';
            html += '<div class="module-desc">Track serialized items</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Bin Report
            html += '<a href="' + getSuiteletUrl('bin') + '" class="module-card active">';
            html += '<div class="module-icon">📁</div>';
            html += '<div class="module-name">Bins</div>';
            html += '<div class="module-desc">View by bin location</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            // Inventory Cycle Report
            html += '<a href="' + getSuiteletUrl('cycle') + '" class="module-card active">';
            html += '<div class="module-icon">🔄</div>';
            html += '<div class="module-name">Inventory Cycle</div>';
            html += '<div class="module-desc">Manage cycle counts</div>';
            html += '<div class="module-status available">Available</div>';
            html += '</a>';

            html += '</div>';
            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== ON-HAND REPORT ====================
        function renderOnHandReport(response, params) {
            var locationSession = getSession('inventory_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var searchQuery = params.q || '';
            var page = parseInt(params.page) || 1;
            var ITEMS_PER_PAGE = 25;

            var html = getHeader('On-Hand Inventory', true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Dashboard</a>';
            html += '</div>';

            // Search Bar
            html += '<div class="search-bar">';
            html += '<form action="/app/site/hosting/scriptlet.nl" method="GET" class="search-form">';
            html += '<input type="hidden" name="script" value="customscript_wms_inventory_sl">';
            html += '<input type="hidden" name="deploy" value="customdeploy_wms_inventory_sl">';
            html += '<input type="hidden" name="action" value="onhand">';
            html += '<div class="search-input-group">';
            html += '<span class="search-icon">🔍</span>';
            html += '<input type="text" name="q" value="' + escapeHtml(searchQuery) + '" class="search-input" placeholder="Search item name or SKU...">';
            html += '<button type="submit" class="search-btn">Search</button>';
            html += '</div>';
            html += '</form>';
            html += '</div>';

            // Build inventory search
            var filters = [
                ['inventorylocation', 'anyof', locationSession.id],
                'AND',
                ['locationquantityonhand', 'greaterthan', '0']
            ];

            if (searchQuery) {
                filters.push('AND', [
                    ['itemid', 'contains', searchQuery],
                    'OR',
                    ['displayname', 'contains', searchQuery]
                ]);
            }

            // Get total count
            var totalCount = 0;
            try {
                search.create({
                    type: 'item',
                    filters: filters,
                    columns: [search.createColumn({name: 'internalid', summary: search.Summary.COUNT})]
                }).run().each(function(r) {
                    totalCount = parseInt(r.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });
            } catch(e) {
                log.error('OnHand Count Error', e.message);
            }

            var totalPages = Math.ceil(totalCount / ITEMS_PER_PAGE);
            var startIndex = (page - 1) * ITEMS_PER_PAGE;

            // Results Header
            html += '<div class="results-header">';
            html += '<span class="results-count">' + totalCount + ' Item' + (totalCount !== 1 ? 's' : '') + '</span>';
            if (searchQuery) {
                html += '<a href="' + getSuiteletUrl('onhand') + '" class="clear-search">Clear</a>';
            }
            html += '</div>';

            // Item List
            html += '<div class="item-list">';

            try {
                var itemSearch = search.create({
                    type: 'item',
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'itemid', sort: search.Sort.ASC}),
                        'displayname',
                        'type',
                        'locationquantityonhand',
                        'locationquantityavailable',
                        'isserialitem',
                        'islotitem'
                    ]
                });

                var results = itemSearch.run().getRange({start: startIndex, end: startIndex + ITEMS_PER_PAGE});

                if (results.length === 0) {
                    html += '<div class="empty-state">';
                    html += '<div class="empty-icon">📦</div>';
                    html += '<div class="empty-text">No inventory found</div>';
                    html += '</div>';
                } else {
                    results.forEach(function(r) {
                        var itemName = r.getValue('itemid');
                        var displayName = r.getValue('displayname') || '';
                        var onHand = parseFloat(r.getValue('locationquantityonhand')) || 0;
                        var available = parseFloat(r.getValue('locationquantityavailable')) || 0;
                        var serVal = r.getValue('isserialitem');
                        var lotVal = r.getValue('islotitem');
                        var isSerial = serVal === true || serVal === 'T' || String(serVal) === 'true';
                        var isLot = lotVal === true || lotVal === 'T' || String(lotVal) === 'true';
                        if (!isSerial && !isLot) {
                            var serText = r.getText('isserialitem') || '';
                            var lotText = r.getText('islotitem') || '';
                            if (serText.toLowerCase() === 'yes') isSerial = true;
                            if (lotText.toLowerCase() === 'yes') isLot = true;
                        }

                        html += '<a href="' + getSuiteletUrl('item_detail', {item_id: r.id}) + '" class="item-card">';
                        html += '<div class="item-main">';
                        html += '<div class="item-name">' + itemName + '</div>';
                        if (displayName) {
                            html += '<div class="item-desc">' + displayName + '</div>';
                        }
                        html += '<div class="item-tags">';
                        if (isSerial) html += '<span class="tag serial">Serial</span>';
                        if (isLot) html += '<span class="tag lot">Lot</span>';
                        html += '</div>';
                        html += '</div>';
                        html += '<div class="item-qty">';
                        html += '<div class="qty-num">' + onHand + '</div>';
                        html += '<div class="qty-label">On Hand</div>';
                        html += '</div>';
                        html += '</a>';
                    });
                }
            } catch(e) {
                log.error('OnHand Search Error', e.message);
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">⚠️</div>';
                html += '<div class="empty-text">Error loading inventory: ' + e.message + '</div>';
                html += '</div>';
            }

            html += '</div>';

            // Pagination
            if (totalPages > 1) {
                html += '<div class="pagination">';
                if (page > 1) {
                    html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=onhand&q=' + encodeURIComponent(searchQuery) + '&page=' + (page - 1) + '" class="page-btn">← Prev</a>';
                }
                html += '<span class="page-info">Page ' + page + ' of ' + totalPages + '</span>';
                if (page < totalPages) {
                    html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=onhand&q=' + encodeURIComponent(searchQuery) + '&page=' + (page + 1) + '" class="page-btn">Next →</a>';
                }
                html += '</div>';
            }

            html += getFooter();
            response.write(html);
        }

        // ==================== SERIAL NUMBER REPORT ====================
        function renderSerialReport(response, params) {
            var locationSession = getSession('inventory_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var searchQuery = params.q || '';
            var page = parseInt(params.page) || 1;
            var ITEMS_PER_PAGE = 25;

            var html = getHeader('Serial Numbers', true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Dashboard</a>';
            html += '</div>';

            // Search Bar
            html += '<div class="search-bar">';
            html += '<form action="/app/site/hosting/scriptlet.nl" method="GET" class="search-form">';
            html += '<input type="hidden" name="script" value="customscript_wms_inventory_sl">';
            html += '<input type="hidden" name="deploy" value="customdeploy_wms_inventory_sl">';
            html += '<input type="hidden" name="action" value="serial">';
            html += '<div class="search-input-group">';
            html += '<span class="search-icon">🔍</span>';
            html += '<input type="text" name="q" value="' + escapeHtml(searchQuery) + '" class="search-input" placeholder="Search serial number or item...">';
            html += '<button type="submit" class="search-btn">Search</button>';
            html += '</div>';
            html += '</form>';
            html += '</div>';

            // Serial Number List
            html += '<div class="serial-list">';

            try {
                // Use inventorybalance to get serial numbers with bin locations
                var filters = [
                    ['location', 'anyof', locationSession.id],
                    'AND',
                    ['onhand', 'greaterthan', '0'],
                    'AND',
                    ['inventorynumber', 'noneof', '@NONE@']
                ];

                var serialSearch = search.create({
                    type: 'inventorybalance',
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'inventorynumber', join: 'inventorynumber', sort: search.Sort.ASC}),
                        search.createColumn({name: 'item'}),
                        search.createColumn({name: 'binnumber'}),
                        search.createColumn({name: 'onhand'}),
                        search.createColumn({name: 'status'})
                    ]
                });

                // If search query, filter results manually
                var allResults = serialSearch.run().getRange({start: 0, end: 1000});
                if (searchQuery) {
                    var searchLower = searchQuery.toLowerCase();
                    allResults = allResults.filter(function(r) {
                        var serialNum = (r.getValue({name: 'inventorynumber', join: 'inventorynumber'}) || '').toLowerCase();
                        var itemName = (r.getText('item') || '').toLowerCase();
                        return serialNum.indexOf(searchLower) !== -1 || itemName.indexOf(searchLower) !== -1;
                    });
                }

                var startIndex = (page - 1) * ITEMS_PER_PAGE;
                var results = allResults.slice(startIndex, startIndex + ITEMS_PER_PAGE);

                if (results.length === 0) {
                    html += '<div class="empty-state">';
                    html += '<div class="empty-icon">🔢</div>';
                    html += '<div class="empty-text">No serial numbers found</div>';
                    html += '</div>';
                } else {
                    results.forEach(function(r) {
                        var serialNum = r.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                        var itemName = r.getText('item');
                        var binName = r.getText('binnumber') || '-';
                        var qty = r.getValue('onhand');
                        var status = r.getText('status') || 'Available';

                        html += '<div class="serial-card">';
                        html += '<div class="serial-main">';
                        html += '<div class="serial-num">' + serialNum + '</div>';
                        html += '<div class="serial-item">' + itemName + '</div>';
                        html += '<div class="serial-bin">Bin: ' + binName + '</div>';
                        html += '</div>';
                        html += '<div class="serial-status ' + (status === 'Available' ? 'available' : 'other') + '">' + status + '</div>';
                        html += '</div>';
                    });
                }
                // Pagination
                var totalResults = allResults.length;
                var totalPages = Math.ceil(totalResults / ITEMS_PER_PAGE);

                if (totalPages > 1) {
                    html += '<div class="pagination">';
                    if (page > 1) {
                        html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=serial&q=' + encodeURIComponent(searchQuery) + '&page=' + (page - 1) + '" class="page-btn">← Prev</a>';
                    }
                    html += '<span class="page-info">Page ' + page + ' of ' + totalPages + ' (' + totalResults + ' serials)</span>';
                    if (page < totalPages) {
                        html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=serial&q=' + encodeURIComponent(searchQuery) + '&page=' + (page + 1) + '" class="page-btn">Next →</a>';
                    }
                    html += '</div>';
                }

            } catch(e) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">⚠️</div>';
                html += '<div class="empty-text">Error loading serials: ' + e.message + '</div>';
                html += '</div>';
            }

            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== BIN REPORT ====================
        function renderBinReport(response, params) {
            var locationSession = getSession('inventory_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var searchQuery = params.q || '';
            var page = parseInt(params.page) || 1;
            var ITEMS_PER_PAGE = 25;

            var html = getHeader('Bin Inventory', true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Dashboard</a>';
            html += '</div>';

            // Search Bar
            html += '<div class="search-bar">';
            html += '<form action="/app/site/hosting/scriptlet.nl" method="GET" class="search-form">';
            html += '<input type="hidden" name="script" value="customscript_wms_inventory_sl">';
            html += '<input type="hidden" name="deploy" value="customdeploy_wms_inventory_sl">';
            html += '<input type="hidden" name="action" value="bin">';
            html += '<div class="search-input-group">';
            html += '<span class="search-icon">🔍</span>';
            html += '<input type="text" name="q" value="' + escapeHtml(searchQuery) + '" class="search-input" placeholder="Search bin name...">';
            html += '<button type="submit" class="search-btn">Search</button>';
            html += '</div>';
            html += '</form>';
            html += '</div>';

            // Bin List - Only show bins WITH inventory
            html += '<div class="bin-list">';

            try {
                // Search inventorybalance to get bins with actual inventory
                var binSearch = search.create({
                    type: 'inventorybalance',
                    filters: [
                        ['location', 'anyof', locationSession.id],
                        'AND',
                        ['onhand', 'greaterthan', '0'],
                        'AND',
                        ['binnumber', 'noneof', '@NONE@']
                    ],
                    columns: [
                        search.createColumn({name: 'binnumber', summary: search.Summary.GROUP, sort: search.Sort.ASC}),
                        search.createColumn({name: 'item', summary: search.Summary.COUNT}),
                        search.createColumn({name: 'onhand', summary: search.Summary.SUM})
                    ]
                });

                // Get all results and filter by search query if provided
                var allBins = [];
                binSearch.run().each(function(r) {
                    var binName = r.getText({name: 'binnumber', summary: search.Summary.GROUP}) || '';
                    var binId = r.getValue({name: 'binnumber', summary: search.Summary.GROUP});
                    var itemCount = parseInt(r.getValue({name: 'item', summary: search.Summary.COUNT})) || 0;
                    var totalQty = parseInt(r.getValue({name: 'onhand', summary: search.Summary.SUM})) || 0;

                    // Filter by search query
                    if (!searchQuery || binName.toLowerCase().indexOf(searchQuery.toLowerCase()) !== -1) {
                        allBins.push({
                            id: binId,
                            name: binName,
                            items: itemCount,
                            qty: totalQty
                        });
                    }
                    return true;
                });

                var startIndex = (page - 1) * ITEMS_PER_PAGE;
                var results = allBins.slice(startIndex, startIndex + ITEMS_PER_PAGE);

                if (results.length === 0) {
                    html += '<div class="empty-state">';
                    html += '<div class="empty-icon">📁</div>';
                    html += '<div class="empty-text">No bins with inventory found</div>';
                    html += '</div>';
                } else {
                    results.forEach(function(bin) {
                        html += '<a href="' + getSuiteletUrl('bin_detail', {bin_id: bin.id}) + '" class="bin-card">';
                        html += '<div class="bin-main">';
                        html += '<div class="bin-name">' + bin.name + '</div>';
                        html += '<div class="bin-qty-info">' + bin.qty + ' units</div>';
                        html += '</div>';
                        html += '<div class="bin-qty">';
                        html += '<div class="qty-num">' + bin.items + '</div>';
                        html += '<div class="qty-label">Items</div>';
                        html += '</div>';
                        html += '</a>';
                    });
                }

                // Pagination
                var totalPages = Math.ceil(allBins.length / ITEMS_PER_PAGE);
                if (totalPages > 1) {
                    html += '<div class="pagination">';
                    if (page > 1) {
                        html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=bin&q=' + encodeURIComponent(searchQuery) + '&page=' + (page - 1) + '" class="page-btn">← Prev</a>';
                    }
                    html += '<span class="page-info">Page ' + page + ' of ' + totalPages + ' (' + allBins.length + ' bins)</span>';
                    if (page < totalPages) {
                        html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=bin&q=' + encodeURIComponent(searchQuery) + '&page=' + (page + 1) + '" class="page-btn">Next →</a>';
                    }
                    html += '</div>';
                }

            } catch(e) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">⚠️</div>';
                html += '<div class="empty-text">Error loading bins: ' + e.message + '</div>';
                html += '</div>';
            }

            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== CYCLE COUNT DASHBOARD ====================
        function renderCycleDashboard(response, params) {
            var locationSession = getSession('inventory_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var filter = params.filter || 'counts';
            var searchQuery = params.q || '';
            var page = parseInt(params.page) || 1;
            var sortBy = params.sortby || 'name';
            var ITEMS_PER_PAGE = 25;

            var html = getHeader('Inventory Cycle', true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Dashboard</a>';
            html += '</div>';

            if (filter === 'counts') {
                // Landing page: title + Create button, no tabs
                html += '<div class="cycle-header cycle-header-row">';
                html += '<div class="cycle-title">Cycle Count</div>';
                html += '<a href="' + getSuiteletUrl('cycle', {filter: 'item'}) + '" class="create-cc-btn">+ Create Cycle Count</a>';
                html += '</div>';
            } else {
                // Create page: back link + title + Item/Bins tabs
                html += '<a href="' + getSuiteletUrl('cycle', {filter: 'counts'}) + '" class="back-link">\u2190 Back to Cycle Counts</a>';
                html += '<div class="cycle-header">';
                html += '<div class="cycle-title">Create Cycle Count</div>';
                html += '</div>';
                html += '<div class="filter-tabs">';
                html += '<a href="' + getSuiteletUrl('cycle', {filter: 'item'}) + '" class="filter-tab' + (filter === 'item' ? ' active' : '') + '">Item</a>';
                html += '<a href="' + getSuiteletUrl('cycle', {filter: 'bins'}) + '" class="filter-tab' + (filter === 'bins' ? ' active' : '') + '">Bins</a>';
                html += '</div>';
            }

            if (filter === 'counts') {
                // ---- Cycle Count Records Tab ----
                html += '<div class="item-list">';

                try {
                    // Get record URL base
                    var ccRecordUrl = url.resolveRecord({recordType: 'customrecord_wms_cycle_count', isEditMode: false});

                    var ccFilters = [
                        ['custrecord_inventory_cycle_location', 'anyof', locationSession.id]
                    ];

                    var ccSearch = search.create({
                        type: 'customrecord_wms_cycle_count',
                        filters: ccFilters,
                        columns: [
                            search.createColumn({name: 'created', sort: search.Sort.DESC}),
                            'custrecord_inventory_cycle_status',
                            'custrecord_inventory_cycle_date',
                            'custrecord_inventory_cycle_memo',
                            'custrecord_inventory_cycle_location',
                            'custrecord_inventory_cycle_adj_id'
                        ]
                    });

                    var ccResults = ccSearch.run().getRange({start: 0, end: 50});

                    if (ccResults.length === 0) {
                        html += '<div class="empty-state">';
                        html += '<div class="empty-icon">📋</div>';
                        html += '<div class="empty-text">No cycle count records found</div>';
                        html += '</div>';
                    } else {
                        // Batch-load all child lines
                        var parentIds = ccResults.map(function(r) { return r.id; });
                        var childLinesByParent = {};
                        parentIds.forEach(function(pid) { childLinesByParent[pid] = []; });

                        try {
                            search.create({
                                type: 'customrecord_wms_cycle_count_line',
                                filters: [
                                    ['custrecord_inv_cycle_ln_parent', 'anyof', parentIds]
                                ],
                                columns: [
                                    'custrecord_inv_cycle_ln_parent',
                                    'custrecord_inv_cycle_ln_item',
                                    'custrecord_inv_cycle_ln_sys_qty',
                                    'custrecord_inv_cycle_ln_phys_cnt',
                                    'custrecord_inv_cycle_ln_variance',
                                    'custrecord_inv_cycle_ln_adj_qty',
                                    'custrecord_inv_cycle_ln_is_ser',
                                    'custrecord_inv_cycle_ln_is_lot',
                                    'custrecord_inv_cycle_ln_ser_json',
                                    'custrecord_inv_cycle_ln_bin',
                                    'custrecord_inv_cycle_ln_new_ser'
                                ]
                            }).run().each(function(r) {
                                var pid = r.getValue('custrecord_inv_cycle_ln_parent');
                                if (childLinesByParent[pid]) {
                                    childLinesByParent[pid].push({
                                        lineId: r.id,
                                        itemId: r.getValue('custrecord_inv_cycle_ln_item'),
                                        itemName: r.getText('custrecord_inv_cycle_ln_item') || r.getValue('custrecord_inv_cycle_ln_item'),
                                        sysQty: r.getValue('custrecord_inv_cycle_ln_sys_qty') || '0',
                                        physCnt: r.getValue('custrecord_inv_cycle_ln_phys_cnt') || '0',
                                        variance: r.getValue('custrecord_inv_cycle_ln_variance') || '0',
                                        adjQty: r.getValue('custrecord_inv_cycle_ln_adj_qty') || '0',
                                        isSerial: r.getValue('custrecord_inv_cycle_ln_is_ser'),
                                        isLot: r.getValue('custrecord_inv_cycle_ln_is_lot'),
                                        serJson: r.getValue('custrecord_inv_cycle_ln_ser_json') || '',
                                        binId: r.getValue('custrecord_inv_cycle_ln_bin') || '',
                                        binName: r.getText('custrecord_inv_cycle_ln_bin') || '',
                                        newSerJson: r.getValue('custrecord_inv_cycle_ln_new_ser') || ''
                                    });
                                }
                                return true;
                            });
                        } catch(childErr) {
                            log.error('Cycle Count Child Lines Error', childErr.message);
                        }

                        // Fetch all location bins for CC tab dropdowns
                        var ccLocationBins = [];
                        try {
                            search.create({
                                type: 'bin',
                                filters: [['location', 'anyof', locationSession.id], 'AND', ['inactive', 'is', 'F']],
                                columns: [search.createColumn({name: 'binnumber', sort: search.Sort.ASC})]
                            }).run().each(function(br) {
                                ccLocationBins.push({binId: br.id, bin: br.getValue('binnumber')});
                                return ccLocationBins.length < 1000;
                            });
                        } catch(binErr) {
                            log.debug('CC Tab - Bin Search', binErr.message);
                        }

                        // Define ccNewSerialsStore early so inline scripts in CC cards can populate it
                        html += '<script>var ccNewSerialsStore={};</script>';

                        ccResults.forEach(function(r) {
                            var statusText = r.getText('custrecord_inventory_cycle_status') || 'In Progress';
                            var statusVal = r.getValue('custrecord_inventory_cycle_status');
                            var memo = r.getValue('custrecord_inventory_cycle_memo') || '';
                            var ccDate = r.getValue('custrecord_inventory_cycle_date') || r.getValue('created') || '';
                            var adjId = r.getValue('custrecord_inventory_cycle_adj_id') || '';
                            var statusClassMap = {'1':'inprogress','2':'approved','3':'rejected','4':'adjusted'};
                            var statusClass = statusClassMap[statusVal] || 'inprogress';
                            var childLines = childLinesByParent[r.id] || [];

                            html += '<div class="cc-record-card">';

                            // Header — clickable to expand/collapse
                            html += '<div class="cc-header" onclick="toggleCC(\'' + r.id + '\')">';
                            html += '<div class="cc-header-left">';
                            html += '<span class="cc-chevron" id="cc-chev-' + r.id + '">&#9654;</span>';
                            html += '<span class="cc-title">CC-' + r.id + '</span>';
                            html += '<span class="tag cc-status ' + statusClass + '">' + escapeHtml(statusText) + '</span>';
                            if (adjId) html += '<span class="tag cc-adj-tag">Adj #' + adjId + '</span>';
                            html += '<span class="cc-count">' + childLines.length + ' items</span>';
                            html += '</div>';
                            html += '<span class="cc-date">' + escapeHtml(ccDate) + '</span>';
                            html += '</div>';

                            if (memo) {
                                html += '<div class="cc-memo">' + escapeHtml(memo) + '</div>';
                            }

                            // Collapsible body
                            html += '<div class="cc-body" id="cc-body-' + r.id + '">';

                            // Lines table
                            if (childLines.length > 0) {
                                html += '<div class="cc-lines">';
                                html += '<div class="cc-line cc-line-head">';
                                html += '<div class="cc-col-item">Item</div>';
                                html += '<div class="cc-col-num">Sys</div>';
                                html += '<div class="cc-col-num">Phys</div>';
                                html += '<div class="cc-col-num">Var</div>';
                                html += '<div class="cc-col-num">Adj</div>';
                                html += '</div>';

                                childLines.forEach(function(line) {
                                    var v = parseFloat(line.variance) || 0;
                                    var varCls = v < 0 ? 'neg' : (v > 0 ? 'pos' : '');
                                    var a = parseFloat(line.adjQty) || 0;
                                    var adjCls = a < 0 ? 'neg' : (a > 0 ? 'pos' : '');
                                    var uid = r.id + '_' + line.lineId;
                                    var hasInvDetail = line.isSerial || line.isLot;

                                    html += '<div class="cc-line">';
                                    html += '<div class="cc-col-item">' + escapeHtml(line.itemName);
                                    if (line.isSerial) html += ' <span class="cc-sn">SN</span>';
                                    else if (line.isLot) html += ' <span class="cc-sn">Lot</span>';
                                    // Bin dropdown for CC line
                                    if (ccLocationBins.length > 0) {
                                        html += '<div class="cc-bin-row"><select id="cc-bin-select-' + uid + '" class="cc-bin-select" data-line="' + line.lineId + '" onclick="event.stopPropagation()">';
                                        html += '<option value="">&mdash; No Bin &mdash;</option>';
                                        ccLocationBins.forEach(function(lb) {
                                            var sel = (String(lb.binId) === String(line.binId)) ? ' selected' : '';
                                            html += '<option value="' + lb.binId + '"' + sel + '>' + escapeHtml(lb.bin) + '</option>';
                                        });
                                        html += '</select></div>';
                                    } else if (line.binName) {
                                        html += '<div class="cc-bin">' + escapeHtml(line.binName) + '</div>';
                                    }
                                    html += '</div>';
                                    html += '<div class="cc-col-num">' + line.sysQty + '</div>';
                                    html += '<div class="cc-col-num"><input type="number" class="cc-input" id="cc-phys-' + uid + '" data-line="' + line.lineId + '" data-item="' + line.itemId + '" data-sys="' + line.sysQty + '" value="' + line.physCnt + '" oninput="ccUpdateLine(\'' + uid + '\')" onclick="event.stopPropagation()"></div>';
                                    html += '<div class="cc-col-num"><span class="cc-var ' + varCls + '" id="cc-var-' + uid + '">' + line.variance + '</span></div>';
                                    html += '<div class="cc-col-num"><input type="number" class="cc-input" id="cc-adj-' + uid + '" value="' + line.adjQty + '" data-line="' + line.lineId + '" oninput="ccAdjColor(\'' + uid + '\')" onclick="event.stopPropagation()"></div>';
                                    html += '</div>';

                                    // Show inventory detail (lot/serial numbers) below the line
                                    if (hasInvDetail && line.serJson) {
                                        try {
                                            var savedNums = JSON.parse(line.serJson);
                                            if (savedNums && savedNums.length > 0) {
                                                html += '<div class="cc-inv-detail">';
                                                html += '<div class="cc-inv-label">' + (line.isSerial ? 'Serials' : 'Lots') + ' (checked at save):</div>';
                                                savedNums.forEach(function(num) {
                                                    html += '<span class="cc-inv-num">' + escapeHtml(String(num)) + '</span>';
                                                });
                                                html += '</div>';
                                            }
                                        } catch(jsonErr) {}
                                    }

                                    // Add New Serial input for CC tab serial items
                                    if (line.isSerial || line.isLot) {
                                        var invLabel = line.isSerial ? 'Serial Numbers' : 'Lot Numbers';
                                        // Pre-populate ccNewSerialsStore from saved newSerJson
                                        var savedNewSer = [];
                                        if (line.newSerJson) {
                                            try { savedNewSer = JSON.parse(line.newSerJson); } catch(nse) {}
                                        }
                                        html += '<div class="cycle-serial-add-section" style="margin:6px 0">';
                                        html += '<div class="cycle-label" style="margin-bottom:6px;font-size:12px">Add New ' + invLabel + '</div>';
                                        html += '<div class="cycle-serial-add-row">';
                                        html += '<input type="text" id="cc-new-serial-input-' + uid + '" class="cycle-serial-input" placeholder="Enter ' + (line.isSerial ? 'serial' : 'lot') + ' number" onclick="event.stopPropagation()" onkeydown="if(event.key===\'Enter\'){event.preventDefault();addCCNewSerial(\'' + uid + '\')}">';
                                        html += '<button onclick="event.stopPropagation();addCCNewSerial(\'' + uid + '\')" class="cycle-btn add-serial" style="padding:6px 12px;font-size:12px">Add</button>';
                                        html += '</div>';
                                        html += '<div id="cc-new-serials-list-' + uid + '" class="cycle-new-serials-list">';
                                        // Render previously saved new serial tags
                                        if (savedNewSer.length > 0) {
                                            savedNewSer.forEach(function(s, i) {
                                                html += '<span class="cycle-new-serial-tag">' + escapeHtml(s.number || String(s)) + ' <a class="remove-serial" onclick="event.stopPropagation();removeCCNewSerial(\'' + uid + '\',' + i + ')">&times;</a></span>';
                                            });
                                        }
                                        html += '</div>';
                                        html += '</div>';
                                        // Inline script to populate ccNewSerialsStore from saved data
                                        if (savedNewSer.length > 0) {
                                            html += '<script>ccNewSerialsStore["' + uid + '"]=' + JSON.stringify(savedNewSer) + ';<\/script>';
                                        }
                                    }
                                });

                                html += '</div>';
                            } else {
                                html += '<div class="cc-no-lines">No lines</div>';
                            }

                            // Actions
                            var hideApproveReject = statusClass !== 'inprogress';
                            html += '<div class="cc-actions">';
                            html += '<button class="cc-approve-btn" id="cc-approve-' + r.id + '" style="' + (hideApproveReject ? 'display:none' : '') + '" onclick="event.stopPropagation();approveCycleRecord(\'' + r.id + '\',this)">Approve</button>';
                            html += '<button class="cc-reject-btn" id="cc-reject-' + r.id + '" style="' + (hideApproveReject ? 'display:none' : '') + '" onclick="event.stopPropagation();rejectCycleRecord(\'' + r.id + '\',this)">Reject</button>';
                            html += '<button class="cc-adjust-btn" id="cc-adjbtn-' + r.id + '" style="' + (adjId ? 'display:none' : (statusClass !== 'approved' ? 'display:none' : '')) + '" onclick="event.stopPropagation();createAdjFromRecord(\'' + r.id + '\',\'' + locationSession.id + '\',this)">Create Adjustment</button>';
                            if (adjId) {
                                var adjRecUrl = url.resolveRecord({recordType: 'inventoryadjustment', recordId: adjId, isEditMode: false});
                                html += '<a href="' + adjRecUrl + '" target="_blank" class="cc-adj-link" onclick="event.stopPropagation()">View Adjustment #' + adjId + '</a>';
                            }
                            html += '<button class="cc-save-btn" onclick="event.stopPropagation();saveCCLines(\'' + r.id + '\',this)">Save Changes</button>';
                            html += '<a href="' + ccRecordUrl + '&id=' + r.id + '" target="_blank" class="cc-open-btn" onclick="event.stopPropagation()">View in NetSuite</a>';
                            html += '<button class="cc-delete-btn" onclick="event.stopPropagation();deleteCycleRecord(\'' + r.id + '\',this)">Delete</button>';
                            html += '</div>';
                            html += '<div class="cc-msg" id="cc-msg-' + r.id + '"></div>';

                            html += '</div>'; // end cc-body

                            html += '</div>';
                        });
                    }
                } catch(e) {
                    log.error('Cycle Count Records Error', e.message);
                    html += '<div class="empty-state">';
                    html += '<div class="empty-icon">⚠️</div>';
                    html += '<div class="empty-text">Error loading records: ' + e.message + '</div>';
                    html += '</div>';
                }

                html += '</div>';

            } else {
                // Search Bar (Item & Bins tabs only)
                html += '<div class="search-bar">';
                html += '<form action="/app/site/hosting/scriptlet.nl" method="GET" class="search-form">';
                html += '<input type="hidden" name="script" value="customscript_wms_inventory_sl">';
                html += '<input type="hidden" name="deploy" value="customdeploy_wms_inventory_sl">';
                html += '<input type="hidden" name="action" value="cycle">';
                html += '<input type="hidden" name="filter" value="' + escapeHtml(filter) + '">';
                html += '<div class="search-input-group">';
                html += '<span class="search-icon">🔍</span>';
                html += '<input type="text" name="q" value="' + escapeHtml(searchQuery) + '" class="search-input" placeholder="' + (filter === 'item' ? 'Search item name or SKU...' : 'Search bin name...') + '">';
                html += '<button type="submit" class="search-btn">Search</button>';
                html += '</div>';
                html += '<div class="filter-row">';
                html += '<select name="sortby" class="filter-select" onchange="this.form.submit()">';
                var sortOpts = [
                    {val:'name', label:'Name (A-Z)'},
                    {val:'value_desc', label:'High to Low'},
                    {val:'value_asc', label:'Low to High'},
                    {val:'qty_desc', label:'Qty: Most'},
                    {val:'qty_asc', label:'Qty: Least'}
                ];
                if (filter === 'item') {
                    sortOpts.push({val:'serial', label:'Serial Items'});
                    sortOpts.push({val:'lot', label:'Lot Items'});
                    sortOpts.push({val:'standard', label:'Standard Items'});
                }
                sortOpts.forEach(function(opt) {
                    html += '<option value="' + opt.val + '"' + (sortBy === opt.val ? ' selected' : '') + '>' + opt.label + '</option>';
                });
                html += '</select>';
                html += '</div>';
                html += '</form>';
                html += '</div>';

              if (filter === 'bins') {
                // ---- Bins Tab ----
                html += '<div class="bin-list">';

                try {
                    var binFilters = [
                        ['location', 'anyof', locationSession.id],
                        'AND',
                        ['onhand', 'greaterthan', '0'],
                        'AND',
                        ['binnumber', 'noneof', '@NONE@']
                    ];
                    var binSearch = search.create({
                        type: 'inventorybalance',
                        filters: binFilters,
                        columns: [
                            search.createColumn({name: 'binnumber', summary: search.Summary.GROUP, sort: search.Sort.ASC}),
                            search.createColumn({name: 'item', summary: search.Summary.COUNT}),
                            search.createColumn({name: 'onhand', summary: search.Summary.SUM})
                        ]
                    });

                    var allBins = [];
                    binSearch.run().each(function(r) {
                        var binName = r.getText({name: 'binnumber', summary: search.Summary.GROUP}) || '';
                        var binId = r.getValue({name: 'binnumber', summary: search.Summary.GROUP});
                        var itemCount = parseInt(r.getValue({name: 'item', summary: search.Summary.COUNT})) || 0;
                        var totalQty = parseInt(r.getValue({name: 'onhand', summary: search.Summary.SUM})) || 0;
                        if (!searchQuery || binName.toLowerCase().indexOf(searchQuery.toLowerCase()) !== -1) {
                            allBins.push({
                                id: binId,
                                name: binName,
                                items: itemCount,
                                qty: totalQty
                            });
                        }
                        return true;
                    });

                    // Sort bins based on sortBy
                    if (sortBy === 'qty_desc' || sortBy === 'value_desc') { allBins.sort(function(a,b){ return b.qty - a.qty; }); }
                    else if (sortBy === 'qty_asc' || sortBy === 'value_asc') { allBins.sort(function(a,b){ return a.qty - b.qty; }); }

                    var startIndex = (page - 1) * ITEMS_PER_PAGE;
                    var results = allBins.slice(startIndex, startIndex + ITEMS_PER_PAGE);

                    // Results Header
                    html += '<div class="results-header">';
                    html += '<span class="results-count">' + allBins.length + ' Bin' + (allBins.length !== 1 ? 's' : '') + '</span>';
                    if (searchQuery) {
                        html += '<a href="' + getSuiteletUrl('cycle', {filter: 'bins'}) + '" class="clear-search">Clear</a>';
                    }
                    html += '</div>';

                    if (results.length === 0) {
                        html += '<div class="empty-state">';
                        html += '<div class="empty-icon">📁</div>';
                        html += '<div class="empty-text">No bins with inventory found</div>';
                        html += '</div>';
                    } else {
                        results.forEach(function(bin) {
                            html += '<div class="cycle-card-wrap">';
                            html += '<input type="checkbox" class="cycle-select-cb" data-id="' + bin.id + '" data-type="bin" onclick="event.stopPropagation();updateMultiSelect()">';
                            html += '<div class="bin-card cycle-card" onclick="toggleBinExpand(\'' + bin.id + '\',\'' + escapeHtml(bin.name) + '\')">';
                            html += '<div class="bin-main">';
                            html += '<div class="bin-name">' + bin.name + '</div>';
                            html += '<div class="bin-qty-info">' + bin.qty + ' units</div>';
                            html += '</div>';
                            html += '<div class="bin-qty">';
                            html += '<div class="qty-num">' + bin.items + '</div>';
                            html += '<div class="qty-label">Items</div>';
                            html += '</div>';
                            html += '<span class="cycle-chevron" id="bin-chevron-' + bin.id + '">&#9660;</span>';
                            html += '</div>';
                            html += '</div>';
                            html += '<div class="cycle-expand" id="bin-expand-' + bin.id + '"></div>';
                        });
                    }

                    // Pagination
                    var totalPages = Math.ceil(allBins.length / ITEMS_PER_PAGE);
                    if (totalPages > 1) {
                        html += '<div class="pagination">';
                        if (page > 1) {
                            html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=cycle&filter=bins&q=' + encodeURIComponent(searchQuery) + '&sortby=' + sortBy + '&page=' + (page - 1) + '" class="page-btn">← Prev</a>';
                        }
                        html += '<span class="page-info">Page ' + page + ' of ' + totalPages + ' (' + allBins.length + ' bins)</span>';
                        if (page < totalPages) {
                            html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=cycle&filter=bins&q=' + encodeURIComponent(searchQuery) + '&sortby=' + sortBy + '&page=' + (page + 1) + '" class="page-btn">Next →</a>';
                        }
                        html += '</div>';
                    }

                } catch(e) {
                    html += '<div class="empty-state">';
                    html += '<div class="empty-icon">⚠️</div>';
                    html += '<div class="empty-text">Error loading bins: ' + e.message + '</div>';
                    html += '</div>';
                }

                html += '</div>';

            } else {
                // ---- Item Tab (default) ----
                var filters = [
                    ['inventorylocation', 'anyof', locationSession.id],
                    'AND',
                    ['locationquantityonhand', 'greaterthan', '0']
                ];

                if (searchQuery) {
                    filters.push('AND', [
                        ['itemid', 'contains', searchQuery],
                        'OR',
                        ['displayname', 'contains', searchQuery]
                    ]);
                }
                if (sortBy === 'serial') {
                    filters.push('AND', ['isserialitem', 'is', 'T']);
                } else if (sortBy === 'lot') {
                    filters.push('AND', ['islotitem', 'is', 'T']);
                } else if (sortBy === 'standard') {
                    filters.push('AND', ['isserialitem', 'is', 'F']);
                    filters.push('AND', ['islotitem', 'is', 'F']);
                }

                // Get total count
                var totalCount = 0;
                try {
                    search.create({
                        type: 'item',
                        filters: filters,
                        columns: [search.createColumn({name: 'internalid', summary: search.Summary.COUNT})]
                    }).run().each(function(r) {
                        totalCount = parseInt(r.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                        return false;
                    });
                } catch(e) {
                    log.error('Cycle Item Count Error', e.message);
                }

                var totalPages = Math.ceil(totalCount / ITEMS_PER_PAGE);
                var startIndex = (page - 1) * ITEMS_PER_PAGE;

                // Results Header
                html += '<div class="results-header">';
                html += '<span class="results-count">' + totalCount + ' Item' + (totalCount !== 1 ? 's' : '') + '</span>';
                if (searchQuery) {
                    html += '<a href="' + getSuiteletUrl('cycle', {filter: 'item'}) + '" class="clear-search">Clear</a>';
                }
                html += '</div>';

                // Item List
                html += '<div class="item-list">';

                try {
                    var itemColumns = [
                        search.createColumn({name: 'itemid', sort: search.Sort.ASC}),
                        'displayname', 'type', 'locationquantityonhand', 'totalvalue',
                        'locationquantityavailable', 'isserialitem', 'islotitem'
                    ];

                    var itemSearch = search.create({
                        type: 'item',
                        filters: filters,
                        columns: itemColumns
                    });

                    // For value/qty sorting, fetch all and sort client-side (NS sorts nulls incorrectly)
                    var results;
                    if (sortBy === 'value_desc' || sortBy === 'value_asc' || sortBy === 'qty_desc' || sortBy === 'qty_asc') {
                        var allItems = [];
                        itemSearch.run().each(function(r) { allItems.push(r); return true; });
                        if (sortBy === 'value_desc') { allItems.sort(function(a,b){ return (parseFloat(b.getValue('totalvalue'))||0) - (parseFloat(a.getValue('totalvalue'))||0); }); }
                        else if (sortBy === 'value_asc') { allItems.sort(function(a,b){ return (parseFloat(a.getValue('totalvalue'))||0) - (parseFloat(b.getValue('totalvalue'))||0); }); }
                        else if (sortBy === 'qty_desc') { allItems.sort(function(a,b){ return (parseFloat(b.getValue('locationquantityonhand'))||0) - (parseFloat(a.getValue('locationquantityonhand'))||0); }); }
                        else if (sortBy === 'qty_asc') { allItems.sort(function(a,b){ return (parseFloat(a.getValue('locationquantityonhand'))||0) - (parseFloat(b.getValue('locationquantityonhand'))||0); }); }
                        totalCount = allItems.length;
                        totalPages = Math.ceil(totalCount / ITEMS_PER_PAGE);
                        results = allItems.slice(startIndex, startIndex + ITEMS_PER_PAGE);
                    } else {
                        results = itemSearch.run().getRange({start: startIndex, end: startIndex + ITEMS_PER_PAGE});
                    }

                    if (results.length === 0) {
                        html += '<div class="empty-state">';
                        html += '<div class="empty-icon">📦</div>';
                        html += '<div class="empty-text">No inventory found</div>';
                        html += '</div>';
                    } else {
                        results.forEach(function(r) {
                            var itemName = r.getValue('itemid');
                            var displayName = r.getValue('displayname') || '';
                            var onHand = parseFloat(r.getValue('locationquantityonhand')) || 0;
                            var totalValue = parseFloat(r.getValue('totalvalue')) || 0;
                            var serVal = r.getValue('isserialitem');
                            var lotVal = r.getValue('islotitem');
                            var isSerial = serVal === true || serVal === 'T' || String(serVal) === 'true';
                            var isLot = lotVal === true || lotVal === 'T' || String(lotVal) === 'true';
                            // Fallback: check getText which returns 'Yes'/'No' for checkboxes
                            if (!isSerial && !isLot) {
                                var serText = r.getText('isserialitem') || '';
                                var lotText = r.getText('islotitem') || '';
                                if (serText.toLowerCase() === 'yes') isSerial = true;
                                if (lotText.toLowerCase() === 'yes') isLot = true;
                            }

                            html += '<div class="cycle-card-wrap">';
                            html += '<input type="checkbox" class="cycle-select-cb" data-id="' + r.id + '" data-qty="' + onHand + '" data-serial="' + (isSerial ? '1' : '0') + '" data-lot="' + (isLot ? '1' : '0') + '" data-type="item" onclick="event.stopPropagation();updateMultiSelect()">';
                            html += '<div class="item-card cycle-card" onclick="toggleCycleExpand(\'' + r.id + '\',' + onHand + ',' + (isSerial ? 'true' : 'false') + ')">';
                            html += '<div class="item-main">';
                            html += '<div class="item-name">' + itemName + '</div>';
                            if (displayName) {
                                html += '<div class="item-desc">' + displayName + '</div>';
                            }
                            html += '<div class="item-tags">';
                            if (isSerial) html += '<span class="tag serial">Serial</span>';
                            if (isLot) html += '<span class="tag lot">Lot</span>';
                            html += '</div>';
                            html += '</div>';
                            html += '<div class="item-stats">';
                            html += '<div class="item-qty">';
                            html += '<div class="qty-num">' + onHand + '</div>';
                            html += '<div class="qty-label">On Hand</div>';
                            html += '</div>';
                            html += '<div class="item-qty">';
                            html += '<div class="qty-num">' + totalValue.toFixed(2) + '</div>';
                            html += '<div class="qty-label">Value</div>';
                            html += '</div>';
                            html += '</div>';
                            html += '<span class="cycle-chevron" id="chevron-' + r.id + '">&#9660;</span>';
                            html += '</div>';
                            html += '</div>';
                            html += '<div class="cycle-expand" id="cycle-expand-' + r.id + '"></div>';
                        });
                    }
                } catch(e) {
                    log.error('Cycle Item Search Error', e.message);
                    html += '<div class="empty-state">';
                    html += '<div class="empty-icon">⚠️</div>';
                    html += '<div class="empty-text">Error loading inventory: ' + e.message + '</div>';
                    html += '</div>';
                }

                html += '</div>';

                // Pagination
                if (totalPages > 1) {
                    html += '<div class="pagination">';
                    if (page > 1) {
                        html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=cycle&filter=item&q=' + encodeURIComponent(searchQuery) + '&sortby=' + sortBy + '&page=' + (page - 1) + '" class="page-btn">← Prev</a>';
                    }
                    html += '<span class="page-info">Page ' + page + ' of ' + totalPages + '</span>';
                    if (page < totalPages) {
                        html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=cycle&filter=item&q=' + encodeURIComponent(searchQuery) + '&sortby=' + sortBy + '&page=' + (page + 1) + '" class="page-btn">Next →</a>';
                    }
                    html += '</div>';
                }
              }
            }

            // Multi-select floating bar
            html += '<div class="multi-select-bar" id="multiSelectBar">';
            html += '<div class="multi-select-info"><span id="multiSelectCount">0</span> selected</div>';
            html += '<button class="multi-select-btn" onclick="saveCycleRecord()">Save Cycle Count</button>';
            html += '</div>';
            html += '<div class="multi-select-status" id="multiSelectStatus"></div>';

            // Client-side JavaScript for cycle count expand
            html += '<script>';
            html += 'var SUITELET_URL="' + getSuiteletUrl() + '";';
            html += 'var LOCATION_ID="' + locationSession.id + '";';
            html += 'var cycleExpandCache={};';
            html += 'var currentOpenId=null;';

            // Multi-select
            html += 'function updateMultiSelect(){';
            html += '  var cbs=document.querySelectorAll(".cycle-select-cb:checked");';
            html += '  var bar=document.getElementById("multiSelectBar");';
            html += '  var countEl=document.getElementById("multiSelectCount");';
            html += '  if(countEl)countEl.textContent=cbs.length;';
            html += '  if(bar){bar.classList.toggle("visible",cbs.length>0);}';
            html += '}';

            // Collect all selected items data and save to NetSuite custom record
            html += 'function saveCycleRecord(){';
            html += '  var statusEl=document.getElementById("multiSelectStatus");';
            html += '  var cbs=document.querySelectorAll(".cycle-select-cb:checked");';
            html += '  if(cbs.length===0){alert("Select at least one item or bin.");return;}';
            // Build lines array from selected items
            html += '  var lines=[];';
            html += '  cbs.forEach(function(cb){';
            html += '    var dtype=cb.getAttribute("data-type");';
            html += '    var did=cb.getAttribute("data-id");';
            html += '    if(dtype==="item"){';
            // Item tab — single item per checkbox
            html += '      var sysQty=parseFloat(cb.getAttribute("data-qty"))||0;';
            html += '      var cached=cycleExpandCache[did];';
            html += '      var isSer=cached?cached.isSerial:(cb.getAttribute("data-serial")==="1");';
            html += '      var isLot=cached?cached.isLot:(cb.getAttribute("data-lot")==="1");';
            html += '      var hasInvDetail=isSer||isLot;';
            html += '      var physInput=document.getElementById("phys-input-"+did);';
            html += '      var physCount=document.getElementById("phys-count-"+did);';
            html += '      var adjInput=document.getElementById("adjust-input-"+did);';
            html += '      var physical=physInput?parseFloat(physInput.value)||0:(physCount?parseFloat(physCount.textContent)||0:0);';
            html += '      var adjustQty=adjInput?parseFloat(adjInput.value)||0:0;';
            html += '      var variance=physical-sysQty;';
            html += '      var checkedSer=hasInvDetail?getCheckedSerials(did):[];';
            html += '      var binSel=document.getElementById("bin-select-"+did);';
            html += '      var itemBinId=binSel?binSel.value:"";';
            html += '      var itemNewSer=getNewSerials(did);';
            html += '      console.log("[saveCycleRecord] Item line: id="+did+", sysQty="+sysQty+", physical="+physical+", variance="+variance+", adjustQty="+adjustQty+", isSer="+isSer+", checkedSer="+checkedSer.length+", newSerials="+itemNewSer.length+", binId="+itemBinId);';
            html += '      lines.push({itemId:did,systemQty:sysQty,physicalCount:physical,variance:variance,adjustQty:adjustQty,isSerial:isSer,isLot:isLot,checkedSerials:checkedSer,binId:itemBinId,newSerials:itemNewSer});';
            html += '    }else if(dtype==="bin"){';
            // Bin tab — multiple items per bin, read from rendered form
            html += '      var binId=did;';
            html += '      var data=binExpandCache[binId];';
            html += '      if(data&&data.items){';
            html += '        data.items.forEach(function(item){';
            html += '          var uid=binId+"_"+item.itemId;';
            html += '          var itemCb=document.querySelector(".bin-item-select-cb[data-bin=\'"+binId+"\'][data-item=\'"+item.itemId+"\']");';
            html += '          if(itemCb&&!itemCb.checked)return;';
            html += '          var physInput=document.getElementById("bin-phys-input-"+uid);';
            html += '          var physCount=document.getElementById("bin-phys-count-"+uid);';
            html += '          var adjInput=document.getElementById("bin-adjust-input-"+uid);';
            html += '          var physical=physInput?parseFloat(physInput.value)||0:(physCount?parseFloat(physCount.textContent)||0:0);';
            html += '          var adjustQty=adjInput?parseFloat(adjInput.value)||0:0;';
            html += '          var variance=physical-item.onHand;';
            html += '          var hasInvDet=item.isSerial||item.isLot;';
            html += '          var checkedSer=hasInvDet?getBinCheckedSerials(uid):[];';
            html += '          var binNewSer=getBinNewSerials(uid);';
            html += '          console.log("[saveCycleRecord] Bin line: uid="+uid+", itemId="+item.itemId+", physical="+physical+", variance="+variance+", adjustQty="+adjustQty+", checkedSer="+checkedSer.length+", newSerials="+binNewSer.length+", binId="+binId);';
            html += '          lines.push({itemId:item.itemId,systemQty:item.onHand,physicalCount:physical,variance:variance,adjustQty:adjustQty,isSerial:item.isSerial,isLot:item.isLot,checkedSerials:checkedSer,binId:binId,newSerials:binNewSer});';
            html += '        });';
            html += '      }';
            html += '    }';
            html += '  });';
            html += '  if(lines.length===0){alert("No count data found. Expand items and enter counts first.");return;}';
            html += '  if(statusEl){statusEl.textContent="Saving to NetSuite...";statusEl.className="multi-select-status visible saving";}';
            html += '  var body={locationId:LOCATION_ID,lines:lines};';
            html += '  console.log("[saveCycleRecord] Sending "+lines.length+" lines to cycle_save_record:",JSON.stringify(body));';
            html += '  fetch(SUITELET_URL+"&action=cycle_save_record",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data.success){';
            html += '        if(statusEl){statusEl.innerHTML="Cycle Count #"+data.recordId+" saved (In Progress) <a href=\\""+data.recordUrl+"\\" target=\\"_blank\\" class=\\"cc-view-link\\">View in NetSuite</a>";statusEl.className="multi-select-status visible success";}';
            html += '      }else{';
            html += '        if(statusEl){statusEl.textContent=data.message||"Save failed";statusEl.className="multi-select-status visible error";}';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      if(statusEl){statusEl.textContent="Error saving record";statusEl.className="multi-select-status visible error";}';
            html += '    });';
            html += '}';

            // toggleCC — expand/collapse cycle count card
            html += 'function toggleCC(id){';
            html += '  var body=document.getElementById("cc-body-"+id);';
            html += '  var chev=document.getElementById("cc-chev-"+id);';
            html += '  if(!body)return;';
            html += '  var open=body.classList.toggle("open");';
            html += '  if(chev)chev.classList.toggle("open",open);';
            html += '}';

            // approveCycleRecord
            html += 'function approveCycleRecord(recordId,btn){';
            html += '  if(!confirm("Approve this cycle count CC-"+recordId+"?"))return;';
            html += '  btn.disabled=true;btn.textContent="Approving...";';
            html += '  fetch(SUITELET_URL+"&action=cycle_approve_record",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recordId:recordId})})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data.success){';
            html += '        btn.style.display="none";';
            html += '        var rejBtn=document.getElementById("cc-reject-"+recordId);if(rejBtn){rejBtn.style.display="none";}';
            html += '        var adjBtn=document.getElementById("cc-adjbtn-"+recordId);if(adjBtn){adjBtn.style.display="";}';
            html += '        var card=btn.closest(".cc-record-card");';
            html += '        if(card){var badge=card.querySelector(".cc-status");if(badge){badge.textContent="Approved";badge.className="tag cc-status approved";}}';
            html += '      }else{';
            html += '        btn.disabled=false;btn.textContent="Approve";alert(data.message||"Approve failed");';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      btn.disabled=false;btn.textContent="Approve";alert("Error approving record");';
            html += '    });';
            html += '}';

            // rejectCycleRecord
            html += 'function rejectCycleRecord(recordId,btn){';
            html += '  if(!confirm("Reject this cycle count CC-"+recordId+"?"))return;';
            html += '  btn.disabled=true;btn.textContent="Rejecting...";';
            html += '  fetch(SUITELET_URL+"&action=cycle_reject_record",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recordId:recordId})})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data.success){';
            html += '        btn.style.display="none";';
            html += '        var apvBtn=document.getElementById("cc-approve-"+recordId);if(apvBtn){apvBtn.style.display="none";}';
            html += '        var card=btn.closest(".cc-record-card");';
            html += '        if(card){var badge=card.querySelector(".cc-status");if(badge){badge.textContent="Rejected";badge.className="tag cc-status rejected";}}';
            html += '      }else{';
            html += '        btn.disabled=false;btn.textContent="Reject";alert(data.message||"Reject failed");';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      btn.disabled=false;btn.textContent="Reject";alert("Error rejecting record");';
            html += '    });';
            html += '}';

            // createAdjFromRecord — reads current UI values, saves them first, then creates adjustment
            html += 'function createAdjFromRecord(recordId,locationId,btn){';
            html += '  var adjInputs=document.querySelectorAll("[id^=cc-adj-"+recordId+"_]");';
            html += '  var lines=[];';
            html += '  adjInputs.forEach(function(el){';
            html += '    var adj=parseFloat(el.value)||0;';
            html += '    if(adj===0)return;';
            html += '    var lineId=el.getAttribute("data-line");';
            html += '    var physEl=document.getElementById("cc-phys-"+recordId+"_"+lineId);';
            html += '    var ccUid=recordId+"_"+lineId;';
            html += '    var ccBinSel=document.getElementById("cc-bin-select-"+ccUid);';
            html += '    var ccBinId=ccBinSel?ccBinSel.value:"";';
            html += '    lines.push({lineId:lineId,itemId:physEl?physEl.getAttribute("data-item"):"",adjQty:adj,newSerials:getCCNewSerials(ccUid),binId:ccBinId});';
            html += '  });';
            html += '  if(lines.length===0){alert("No lines with non-zero adjust qty");return;}';
            html += '  if(!confirm("Create Inventory Adjustment from CC-"+recordId+" for "+lines.length+" line(s)?"))return;';
            html += '  btn.disabled=true;btn.textContent="Saving & Creating...";';
            // Collect newSerials map for passing to server
            html += '  var newSerialsMap={};';
            html += '  var binIdMap={};';
            html += '  lines.forEach(function(ln){if(ln.newSerials&&ln.newSerials.length>0)newSerialsMap[ln.lineId]=ln.newSerials;if(ln.binId)binIdMap[ln.lineId]=ln.binId;});';
            html += '  console.log("[createAdjFromRecord] recordId="+recordId+", lines="+lines.length+", newSerialsMap:",JSON.stringify(newSerialsMap),", binIdMap:",JSON.stringify(binIdMap));';
            // Save changes first, then create adjustment
            html += '  var saveInputs=document.querySelectorAll("[id^=cc-phys-"+recordId+"_],[id^=cc-adj-"+recordId+"_]");';
            html += '  var lineMap={};';
            html += '  saveInputs.forEach(function(el){';
            html += '    var lid=el.getAttribute("data-line");if(!lid)return;';
            html += '    if(!lineMap[lid])lineMap[lid]={lineId:lid};';
            html += '    if(el.id.indexOf("cc-phys-")===0){lineMap[lid].physCnt=parseFloat(el.value)||0;lineMap[lid].sysQty=parseFloat(el.getAttribute("data-sys"))||0;lineMap[lid].itemId=el.getAttribute("data-item");}';
            html += '    if(el.id.indexOf("cc-adj-")===0)lineMap[lid].adjQty=parseFloat(el.value)||0;';
            html += '  });';
            html += '  var saveLines=Object.keys(lineMap).map(function(k){var l=lineMap[k];l.variance=l.physCnt-l.sysQty;return l;});';
            html += '  fetch(SUITELET_URL+"&action=cycle_update_lines",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recordId:recordId,lines:saveLines})})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(){';
            html += '      return fetch(SUITELET_URL+"&action=cycle_adjust_from_record",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recordId:recordId,locationId:locationId,newSerialsMap:newSerialsMap,binIdMap:binIdMap})});';
            html += '    })';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data._debug){console.log("ADJ-FROM-REC _debug:",data._debug);}';
            html += '      if(data.success){';
            html += '        var link=document.createElement("a");link.href=data.adjustmentUrl;link.target="_blank";link.textContent="View Adjustment #"+data.adjustmentId;link.className="cc-adj-link";link.onclick=function(e){e.stopPropagation();};btn.parentNode.replaceChild(link,btn);var card=link.closest(".cc-record-card");if(card){var badge=card.querySelector(".cc-status");if(badge){badge.textContent="Adjusted";badge.className="tag cc-status adjusted";}}';
            html += '      }else{';
            html += '        btn.disabled=false;btn.textContent="Create Adjustment";alert(data.message||"Failed to create adjustment");';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      btn.disabled=false;btn.textContent="Create Adjustment";alert("Error creating adjustment");';
            html += '    });';
            html += '}';

            // deleteCycleRecord
            html += 'function deleteCycleRecord(recordId,btn){';
            html += '  if(!confirm("Delete cycle count CC-"+recordId+"?\\nThis will delete all lines and the associated inventory adjustment (if any)."))return;';
            html += '  btn.disabled=true;btn.textContent="Deleting...";';
            html += '  fetch(SUITELET_URL+"&action=cycle_delete_record",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recordId:recordId})})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data.success){';
            html += '        var card=btn.closest(".cc-record-card");';
            html += '        if(card)card.style.display="none";';
            html += '      }else{';
            html += '        btn.disabled=false;btn.textContent="Delete";alert(data.message||"Delete failed");';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      btn.disabled=false;btn.textContent="Delete";alert("Error deleting record");';
            html += '    });';
            html += '}';

            // ccUpdateLine — recalc variance when phys changes
            html += 'function ccUpdateLine(uid){';
            html += '  var physEl=document.getElementById("cc-phys-"+uid);';
            html += '  var varEl=document.getElementById("cc-var-"+uid);';
            html += '  var adjEl=document.getElementById("cc-adj-"+uid);';
            html += '  if(!physEl||!varEl)return;';
            html += '  var sys=parseFloat(physEl.getAttribute("data-sys"))||0;';
            html += '  var phys=parseFloat(physEl.value)||0;';
            html += '  var v=phys-sys;';
            html += '  varEl.textContent=v;';
            html += '  varEl.className="cc-var "+(v<0?"neg":(v>0?"pos":""));';
            html += '  if(adjEl){adjEl.value=v;ccAdjColor(uid);}';
            html += '}';

            // ccAdjColor — color adjust input
            html += 'function ccAdjColor(uid){';
            html += '  var adjEl=document.getElementById("cc-adj-"+uid);';
            html += '  if(!adjEl)return;';
            html += '  var v=parseFloat(adjEl.value)||0;';
            html += '  adjEl.style.color=v<0?"#dc2626":(v>0?"#059669":"#374151");';
            html += '}';

            // ccNewSerialsStore is defined earlier (before CC cards) so inline scripts can populate it
            html += 'function addCCNewSerial(uid){';
            html += '  var inp=document.getElementById("cc-new-serial-input-"+uid);';
            html += '  if(!inp)return;';
            html += '  var val=inp.value.trim();';
            html += '  if(!val){alert("Enter a serial number.");return;}';
            html += '  if(!ccNewSerialsStore[uid])ccNewSerialsStore[uid]=[];';
            html += '  var dup=false;';
            html += '  ccNewSerialsStore[uid].forEach(function(s){if(s.number===val)dup=true;});';
            html += '  if(dup){alert("Serial number already exists.");return;}';
            html += '  ccNewSerialsStore[uid].push({number:val});';
            html += '  console.log("[addCCNewSerial] Added serial="+val+" for uid="+uid+", store now:",JSON.stringify(ccNewSerialsStore[uid]));';
            html += '  inp.value="";';
            html += '  renderCCNewSerialsList(uid);';
            html += '}';
            html += 'function removeCCNewSerial(uid,index){';
            html += '  if(ccNewSerialsStore[uid])ccNewSerialsStore[uid].splice(index,1);';
            html += '  renderCCNewSerialsList(uid);';
            html += '}';
            html += 'function renderCCNewSerialsList(uid){';
            html += '  var el=document.getElementById("cc-new-serials-list-"+uid);';
            html += '  if(!el)return;';
            html += '  var arr=ccNewSerialsStore[uid]||[];';
            html += '  var h="";';
            html += '  arr.forEach(function(s,i){';
            html += '    h+="<span class=\\"cycle-new-serial-tag\\">"+s.number+" <a class=\\"remove-serial\\" onclick=\\"event.stopPropagation();removeCCNewSerial(\'"+uid+"\',"+i+")\\">&times;</a></span>";';
            html += '  });';
            html += '  el.innerHTML=h;';
            html += '}';
            html += 'function getCCNewSerials(uid){';
            html += '  return ccNewSerialsStore[uid]||[];';
            html += '}';

            // saveCCLines — save edited lines back to NetSuite
            html += 'function saveCCLines(recordId,btn){';
            html += '  var inputs=document.querySelectorAll("[id^=cc-phys-"+recordId+"_],[id^=cc-adj-"+recordId+"_]");';
            html += '  var lineMap={};';
            html += '  inputs.forEach(function(el){';
            html += '    var lineId=el.getAttribute("data-line");';
            html += '    if(!lineId)return;';
            html += '    if(!lineMap[lineId])lineMap[lineId]={lineId:lineId};';
            html += '    if(el.id.indexOf("cc-phys-")===0){';
            html += '      lineMap[lineId].physCnt=parseFloat(el.value)||0;';
            html += '      lineMap[lineId].sysQty=parseFloat(el.getAttribute("data-sys"))||0;';
            html += '      lineMap[lineId].itemId=el.getAttribute("data-item");';
            html += '    }';
            html += '    if(el.id.indexOf("cc-adj-")===0)lineMap[lineId].adjQty=parseFloat(el.value)||0;';
            html += '  });';
            html += '  var lines=Object.keys(lineMap).map(function(k){var l=lineMap[k];l.variance=l.physCnt-l.sysQty;var ccUid=recordId+"_"+k;l.newSerials=getCCNewSerials(ccUid);var bSel=document.getElementById("cc-bin-select-"+ccUid);l.binId=bSel?bSel.value:"";return l;});';
            html += '  if(lines.length===0){alert("No lines found");return;}';
            html += '  console.log("[saveCCLines] recordId="+recordId+", lines:",JSON.stringify(lines));';
            html += '  var msgEl=document.getElementById("cc-msg-"+recordId);';
            html += '  btn.disabled=true;btn.textContent="Saving...";';
            html += '  if(msgEl){msgEl.textContent="Saving...";msgEl.className="cc-msg saving";}';
            html += '  fetch(SUITELET_URL+"&action=cycle_update_lines",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recordId:recordId,lines:lines})})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      btn.disabled=false;btn.textContent="Save Changes";';
            html += '      if(data.success){';
            html += '        if(msgEl){msgEl.textContent="Saved successfully";msgEl.className="cc-msg success";}var card=btn.closest(".cc-record-card");if(card){var badge=card.querySelector(".cc-status");if(badge&&badge.textContent==="Rejected"){badge.textContent="In Progress";badge.className="tag cc-status inprogress";var apvBtn=document.getElementById("cc-approve-"+recordId);if(apvBtn)apvBtn.style.display="";var rejBtn=document.getElementById("cc-reject-"+recordId);if(rejBtn)rejBtn.style.display="";}}';
            html += '      }else{';
            html += '        if(msgEl){msgEl.textContent=data.message||"Save failed";msgEl.className="cc-msg error";}';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      btn.disabled=false;btn.textContent="Save Changes";';
            html += '      if(msgEl){msgEl.textContent="Error saving";msgEl.className="cc-msg error";}';
            html += '    });';
            html += '}';

            // toggleCycleExpand
            html += 'function toggleCycleExpand(itemId,systemQty,isSerial){';
            html += '  var el=document.getElementById("cycle-expand-"+itemId);';
            html += '  var chev=document.getElementById("chevron-"+itemId);';
            html += '  if(!el)return;';
            html += '  if(el.classList.contains("open")){';
            html += '    el.classList.remove("open");';
            html += '    if(chev)chev.classList.remove("open");';
            html += '    currentOpenId=null;';
            html += '    return;';
            html += '  }';
            html += '  if(currentOpenId&&currentOpenId!==itemId){';
            html += '    var prev=document.getElementById("cycle-expand-"+currentOpenId);';
            html += '    var prevChev=document.getElementById("chevron-"+currentOpenId);';
            html += '    if(prev)prev.classList.remove("open");';
            html += '    if(prevChev)prevChev.classList.remove("open");';
            html += '  }';
            html += '  currentOpenId=itemId;';
            html += '  el.classList.add("open");';
            html += '  if(chev)chev.classList.add("open");';
            html += '  if(cycleExpandCache[itemId]){';
            html += '    renderCycleForm(itemId,cycleExpandCache[itemId],systemQty);';
            html += '    return;';
            html += '  }';
            html += '  el.innerHTML="<div class=\\"cycle-form\\"><div class=\\"cycle-status saving\\">Loading...</div></div>";';
            html += '  fetch(SUITELET_URL+"&action=cycle_item_data&item_id="+itemId+"&location_id="+LOCATION_ID)';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data.success){';
            html += '        cycleExpandCache[itemId]=data;';
            html += '        renderCycleForm(itemId,data,systemQty);';
            html += '      }else{';
            html += '        el.innerHTML="<div class=\\"cycle-form\\"><div class=\\"cycle-status error\\">"+data.message+"</div></div>";';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      el.innerHTML="<div class=\\"cycle-form\\"><div class=\\"cycle-status error\\">Error loading data</div></div>";';
            html += '    });';
            html += '}';

            // renderCycleForm
            html += 'function renderCycleForm(itemId,data,systemQty){';
            html += '  var el=document.getElementById("cycle-expand-"+itemId);';
            html += '  if(!el)return;';
            html += '  var isSerial=data.isSerial;';
            html += '  var isLot=data.isLot;';
            html += '  var hasInvDetail=isSerial||isLot;';
            html += '  var saved=data.savedCount;';
            html += '  var invNums=data.invNumbers||data.serials||[];';
            html += '  var h="<div class=\\"cycle-form\\">";';
            html += '  h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">System Qty</span><span class=\\"cycle-value\\">"+systemQty+"</span></div>";';
            html += '  if(isSerial) h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Type</span><span class=\\"cycle-value\\">Serialized</span></div>";';
            html += '  else if(isLot) h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Type</span><span class=\\"cycle-value\\">Lot Numbered</span></div>";';
            // Bin dropdown for bin-managed items
            html += '  var bins=data.bins||[];';
            html += '  if(bins.length>0){';
            html += '    h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Bin</span>";';
            html += '    h+="<select id=\\"bin-select-"+itemId+"\\" class=\\"cycle-bin-select\\">";';
            html += '    h+="<option value=\\"\\">-- Select Bin --</option>";';
            html += '    var firstBinId=bins.length>0?(bins[0].binId||""):"";';
            html += '    bins.forEach(function(b){';
            html += '      var lbl=(b.bin||"Unassigned")+(b.onHand>0?" (Qty: "+b.onHand+")":"");';
            html += '      var isSel=(b.binId||"")===firstBinId?" selected":"";';
            html += '      h+="<option value=\\""+(b.binId||"")+"\\""+isSel+">"+lbl+"</option>";';
            html += '    });';
            html += '    h+="</select></div>";';
            html += '  }';
            // Show inventory numbers section for serial or lot items
            html += '  if(hasInvDetail&&invNums.length>0){';
            html += '    h+="<div class=\\"cycle-serial-section\\">";';
            html += '    h+="<div class=\\"cycle-label\\" style=\\"margin-bottom:8px\\">"+(isSerial?"Serial Numbers":"Lot Numbers")+"</div>";';
            html += '    var savedChecked=saved&&saved.checkedSerials?saved.checkedSerials:null;';
            html += '    invNums.forEach(function(s){';
            html += '      var num=s.number||s.serial||"";';
            html += '      var checked=savedChecked?savedChecked.indexOf(num)!==-1:true;';
            html += '      h+="<div class=\\"cycle-serial-row\\">";';
            html += '      h+="<input type=\\"checkbox\\" class=\\"cycle-serial-cb\\" data-item=\\""+itemId+"\\" data-serial=\\""+num+"\\" data-invid=\\""+( s.id||"")+"\\" data-qty=\\""+(s.qty||1)+"\\" "+(checked?"checked":"")+' +
                   '" onchange=\\"updateSerialCount(\'"+itemId+"\',"+systemQty+")\\">";';
            html += '      h+="<span class=\\"cycle-serial-num\\">"+num+"</span>";';
            html += '      if(isLot) h+="<span class=\\"cycle-serial-bin\\">Qty: "+(s.qty||0)+"</span>";';
            html += '      else h+="<span class=\\"cycle-serial-bin\\">"+(s.bin||"-")+"</span>";';
            html += '      h+="</div>";';
            html += '    });';
            html += '    h+="</div>";';
            // Add New Serial/Lot input section (serial or lot items)
            html += '    if(isSerial||isLot){';
            html += '      var addLabel=isSerial?"Serial Numbers":"Lot Numbers";';
            html += '      var addPlaceholder=isSerial?"serial":"lot";';
            html += '      h+="<div class=\\"cycle-serial-add-section\\">";';
            html += '      h+="<div class=\\"cycle-label\\" style=\\"margin-bottom:8px\\">Add New "+addLabel+"</div>";';
            html += '      h+="<div class=\\"cycle-serial-add-row\\">";';
            html += '      h+="<input type=\\"text\\" id=\\"new-serial-input-"+itemId+"\\" class=\\"cycle-serial-input\\" placeholder=\\"Enter "+addPlaceholder+" number\\" onclick=\\"event.stopPropagation()\\" onkeydown=\\"if(event.key===\'Enter\'){event.preventDefault();addNewSerial(\'"+itemId+"\',"+systemQty+")}\\">";';
            html += '      h+="<button onclick=\\"event.stopPropagation();addNewSerial(\'"+itemId+"\',"+systemQty+")\\" class=\\"cycle-btn add-serial\\">Add</button>";';
            html += '      h+="</div>";';
            html += '      h+="<div id=\\"new-serials-list-"+itemId+"\\" class=\\"cycle-new-serials-list\\"></div>";';
            html += '      h+="</div>";';
            html += '    }';
            // Physical count: for serial = count of checked + new serials, for lot = sum of checked qtys
            html += '    var initCount=0;';
            html += '    var newSerCount=(newSerialsStore[itemId]||[]).length;';
            html += '    if(isSerial){initCount=(savedChecked?savedChecked.length:invNums.length)+newSerCount;}';
            html += '    else{invNums.forEach(function(s){var num=s.number||s.serial||"";var ck=savedChecked?savedChecked.indexOf(num)!==-1:true;if(ck)initCount+=(s.qty||0);});initCount+=newSerCount;}';
            html += '    var initVariance=initCount-systemQty;';
            html += '    h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Physical Count</span><span class=\\"cycle-value\\" id=\\"phys-count-"+itemId+"\\">"+initCount+"</span></div>";';
            html += '  }else{';
            html += '    h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Type</span><span class=\\"cycle-value\\">Standard</span></div>";';
            html += '    var savedPhys=saved?saved.physicalCount:"";';
            html += '    h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Physical Count</span>';
            html += '    <input type=\\"number\\" class=\\"cycle-count-input\\" id=\\"phys-input-"+itemId+"\\" value=\\""+savedPhys+"\\" min=\\"0\\" placeholder=\\"Enter count\\" oninput=\\"updateVariance(\'"+itemId+"\',"+systemQty+")\\">';
            html += '    </span></div>";';
            html += '    var initVariance=savedPhys!==""?(parseFloat(savedPhys)-systemQty):"";';
            html += '  }';
            html += '  var varClass=initVariance===""?"zero":(initVariance<0?"negative":(initVariance>0?"positive":"zero"));';
            html += '  var varDisplay=initVariance===""?"-":initVariance;';
            html += '  h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Variance</span><span class=\\"cycle-value "+varClass+"\\" id=\\"variance-"+itemId+"\\">"+varDisplay+"</span></div>";';
            html += '  var initAdjust=initVariance===""?"":initVariance;';
            html += '  h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Adjust Qty</span><input type=\\"number\\" class=\\"cycle-count-input\\" id=\\"adjust-input-"+itemId+"\\" value=\\""+initAdjust+"\\" placeholder=\\"Adjust qty\\" onclick=\\"event.stopPropagation()\\" oninput=\\"updateAdjustColor(\'"+itemId+"\')\\"></span></div>";';
            html += '  h+="<div class=\\"cycle-actions\\">";';
            html += '  h+="<button class=\\"cycle-btn save\\" onclick=\\"event.stopPropagation();saveCycleCount(\'"+itemId+"\',"+systemQty+","+hasInvDetail+")\\">Save Count</button>";';
            html += '  h+="<button class=\\"cycle-btn adjust\\" onclick=\\"event.stopPropagation();createAdjustment(\'"+itemId+"\',"+systemQty+","+hasInvDetail+")\\">Create Adjustment</button>";';
            html += '  h+="</div>";';
            html += '  h+="<div class=\\"cycle-status\\" id=\\"status-"+itemId+"\\"></div>";';
            html += '  h+="</div>";';
            html += '  el.innerHTML=h;';
            html += '  if((isSerial||isLot)&&newSerialsStore[itemId]&&newSerialsStore[itemId].length>0){renderNewSerialsList(itemId,systemQty);}';
            html += '}';

            // updateVariance
            html += 'function updateVariance(itemId,systemQty){';
            html += '  var input=document.getElementById("phys-input-"+itemId);';
            html += '  var varEl=document.getElementById("variance-"+itemId);';
            html += '  var adjInput=document.getElementById("adjust-input-"+itemId);';
            html += '  if(!input||!varEl)return;';
            html += '  var val=input.value;';
            html += '  if(val===""||isNaN(val)){varEl.textContent="-";varEl.className="cycle-value zero";if(adjInput)adjInput.value="";return;}';
            html += '  var variance=parseFloat(val)-systemQty;';
            html += '  varEl.textContent=variance;';
            html += '  varEl.className="cycle-value "+(variance<0?"negative":(variance>0?"positive":"zero"));';
            html += '  if(adjInput){adjInput.value=variance;updateAdjustColor(itemId);}';
            html += '}';

            // updateSerialCount — works for both serial (count+newSerials) and lot (sum qty)
            html += 'function updateSerialCount(itemId,systemQty){';
            html += '  var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+itemId+"\']");';
            html += '  var count=0;';
            html += '  cbs.forEach(function(cb){if(cb.checked){var q=parseFloat(cb.getAttribute("data-qty"))||1;count+=q;}});';
            html += '  count+=(newSerialsStore[itemId]||[]).length;';
            html += '  var physEl=document.getElementById("phys-count-"+itemId);';
            html += '  var varEl=document.getElementById("variance-"+itemId);';
            html += '  var adjInput=document.getElementById("adjust-input-"+itemId);';
            html += '  if(physEl)physEl.textContent=count;';
            html += '  if(varEl){';
            html += '    var variance=count-systemQty;';
            html += '    varEl.textContent=variance;';
            html += '    varEl.className="cycle-value "+(variance<0?"negative":(variance>0?"positive":"zero"));';
            html += '    if(adjInput){adjInput.value=variance;updateAdjustColor(itemId);}';
            html += '  }';
            html += '}';

            // getCheckedSerials
            html += 'function getCheckedSerials(itemId){';
            html += '  var serials=[];';
            html += '  var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+itemId+"\']");';
            html += '  cbs.forEach(function(cb){if(cb.checked)serials.push(cb.getAttribute("data-serial"))});';
            html += '  return serials;';
            html += '}';
            // getUncheckedInvDetails — returns unchecked inventory numbers with id and qty for adjustments
            html += 'function getUncheckedInvDetails(itemId){';
            html += '  var items=[];';
            html += '  var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+itemId+"\']");';
            html += '  cbs.forEach(function(cb){if(!cb.checked)items.push({number:cb.getAttribute("data-serial"),id:cb.getAttribute("data-invid"),qty:parseFloat(cb.getAttribute("data-qty"))||1})});';
            html += '  return items;';
            html += '}';

            // newSerialsStore — global store for new serials added via input { itemId: [{number:'SN001'},...] }
            html += 'var newSerialsStore={};';
            html += 'function addNewSerial(itemId,systemQty){';
            html += '  var inp=document.getElementById("new-serial-input-"+itemId);';
            html += '  if(!inp)return;';
            html += '  var val=inp.value.trim();';
            html += '  if(!val){alert("Enter a serial number.");return;}';
            html += '  if(!newSerialsStore[itemId])newSerialsStore[itemId]=[];';
            html += '  var dup=false;';
            html += '  newSerialsStore[itemId].forEach(function(s){if(s.number===val)dup=true;});';
            html += '  if(!dup){var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+itemId+"\']");cbs.forEach(function(cb){if(cb.getAttribute("data-serial")===val)dup=true;});}';
            html += '  if(dup){alert("Serial number already exists.");return;}';
            html += '  newSerialsStore[itemId].push({number:val});';
            html += '  console.log("[addNewSerial] Added serial="+val+" for itemId="+itemId+", store now:",JSON.stringify(newSerialsStore[itemId]));';
            html += '  inp.value="";';
            html += '  renderNewSerialsList(itemId,systemQty);';
            html += '  updateSerialCount(itemId,systemQty);';
            html += '}';
            html += 'function removeNewSerial(itemId,index,systemQty){';
            html += '  if(newSerialsStore[itemId])newSerialsStore[itemId].splice(index,1);';
            html += '  renderNewSerialsList(itemId,systemQty);';
            html += '  updateSerialCount(itemId,systemQty);';
            html += '}';
            html += 'function renderNewSerialsList(itemId,systemQty){';
            html += '  var el=document.getElementById("new-serials-list-"+itemId);';
            html += '  if(!el)return;';
            html += '  var arr=newSerialsStore[itemId]||[];';
            html += '  var h="";';
            html += '  arr.forEach(function(s,i){';
            html += '    h+="<span class=\\"cycle-new-serial-tag\\">"+s.number+" <a class=\\"remove-serial\\" onclick=\\"event.stopPropagation();removeNewSerial(\'"+itemId+"\',"+i+","+systemQty+")\\">&times;</a></span>";';
            html += '  });';
            html += '  el.innerHTML=h;';
            html += '}';
            html += 'function getNewSerials(itemId){';
            html += '  return newSerialsStore[itemId]||[];';
            html += '}';

            // updateAdjustColor
            html += 'function updateAdjustColor(itemId){';
            html += '  var adjInput=document.getElementById("adjust-input-"+itemId);';
            html += '  if(!adjInput)return;';
            html += '  var v=parseFloat(adjInput.value);';
            html += '  adjInput.style.borderColor=isNaN(v)||v===0?"#e5e7eb":(v<0?"#dc2626":"#059669");';
            html += '  adjInput.style.color=isNaN(v)||v===0?"#1a365d":(v<0?"#dc2626":"#059669");';
            html += '}';

            // saveCycleCount
            html += 'function saveCycleCount(itemId,systemQty,isSerial){';
            html += '  var statusEl=document.getElementById("status-"+itemId);';
            html += '  if(statusEl){statusEl.textContent="Saving...";statusEl.className="cycle-status saving";}';
            html += '  var physicalCount;';
            html += '  var checkedSerials=[];';
            html += '  if(isSerial){';
            html += '    checkedSerials=getCheckedSerials(itemId);';
            html += '    var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+itemId+"\']");';
            html += '    physicalCount=0;';
            html += '    cbs.forEach(function(cb){if(cb.checked){physicalCount+=parseFloat(cb.getAttribute("data-qty"))||1;}});';
            html += '  }else{';
            html += '    var input=document.getElementById("phys-input-"+itemId);';
            html += '    physicalCount=input?parseFloat(input.value)||0:0;';
            html += '  }';
            html += '  var variance=physicalCount-systemQty;';
            html += '  var binSelect=document.getElementById("bin-select-"+itemId);';
            html += '  var binId=binSelect?binSelect.value:"";';
            html += '  var body={itemId:itemId,locationId:LOCATION_ID,physicalCount:physicalCount,systemQty:systemQty,variance:variance,isSerial:isSerial,checkedSerials:checkedSerials,binId:binId};';
            html += '  fetch(SUITELET_URL+"&action=cycle_save_count",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data.success){';
            html += '        if(statusEl){statusEl.textContent="Count saved successfully";statusEl.className="cycle-status success";}';
            html += '        if(cycleExpandCache[itemId]){cycleExpandCache[itemId].savedCount={physicalCount:physicalCount,checkedSerials:checkedSerials};}';
            html += '      }else{';
            html += '        if(statusEl){statusEl.textContent=data.message||"Save failed";statusEl.className="cycle-status error";}';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      if(statusEl){statusEl.textContent="Error saving count";statusEl.className="cycle-status error";}';
            html += '    });';
            html += '}';

            // createAdjustment
            html += 'function createAdjustment(itemId,systemQty,isSerial){';
            html += '  var adjInput=document.getElementById("adjust-input-"+itemId);';
            html += '  if(!adjInput||adjInput.value===""||isNaN(adjInput.value)){alert("Enter an adjust quantity.");return;}';
            html += '  var adjustQty=parseFloat(adjInput.value);';
            html += '  if(adjustQty===0){alert("Adjust quantity is zero.");return;}';
            html += '  var checkedSerials=getCheckedSerials(itemId);';
            html += '  var uncheckedInv=getUncheckedInvDetails(itemId);';
            html += '  var physEl=document.getElementById("phys-count-"+itemId);';
            html += '  var physInput=document.getElementById("phys-input-"+itemId);';
            html += '  var physicalCount=physEl?parseFloat(physEl.textContent)||0:(physInput?parseFloat(physInput.value)||0:0);';
            html += '  if(!confirm("Create Inventory Adjustment?\\nAdjust Qty: "+adjustQty+"\\nThis will adjust inventory in NetSuite."))return;';
            html += '  var statusEl=document.getElementById("status-"+itemId);';
            html += '  if(statusEl){statusEl.textContent="Creating adjustment...";statusEl.className="cycle-status saving";}';
            html += '  var binSelect=document.getElementById("bin-select-"+itemId);';
            html += '  var binId=binSelect?binSelect.value:"";';
            html += '  var body={itemId:itemId,locationId:LOCATION_ID,physicalCount:physicalCount,systemQty:systemQty,variance:adjustQty,isSerial:isSerial,checkedSerials:checkedSerials,uncheckedInv:uncheckedInv,binId:binId,newSerials:getNewSerials(itemId)};';
            html += '  console.log("[createAdjustment] itemId="+itemId+", adjustQty="+adjustQty+", binId="+binId+", uncheckedInv="+uncheckedInv.length+", newSerials="+body.newSerials.length,body);';
            html += '  fetch(SUITELET_URL+"&action=cycle_create_adjustment",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data._debug){console.log("ITEM-ADJ _debug:",data._debug);}';
            html += '      if(data.success){';
            html += '        if(statusEl){statusEl.innerHTML="Adjustment #"+data.adjustmentId+" created <a href=\\""+data.adjustmentUrl+"\\" target=\\"_blank\\" onclick=\\"event.stopPropagation()\\" style=\\"color:#2563eb;text-decoration:underline\\">View in NetSuite</a>";statusEl.className="cycle-status success";}';
            html += '        delete cycleExpandCache[itemId];';
            html += '      }else{';
            html += '        if(statusEl){statusEl.textContent=data.message||"Adjustment failed";statusEl.className="cycle-status error";}';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      if(statusEl){statusEl.textContent="Error creating adjustment";statusEl.className="cycle-status error";}';
            html += '    });';
            html += '}';

            // ---- Bin expand functions ----
            html += 'var binExpandCache={};';
            html += 'var currentOpenBinId=null;';

            // toggleBinExpand
            html += 'function toggleBinExpand(binId,binName){';
            html += '  var el=document.getElementById("bin-expand-"+binId);';
            html += '  var chev=document.getElementById("bin-chevron-"+binId);';
            html += '  if(!el)return;';
            html += '  if(el.classList.contains("open")){';
            html += '    el.classList.remove("open");';
            html += '    if(chev)chev.classList.remove("open");';
            html += '    currentOpenBinId=null;';
            html += '    return;';
            html += '  }';
            html += '  if(currentOpenBinId&&currentOpenBinId!==binId){';
            html += '    var prev=document.getElementById("bin-expand-"+currentOpenBinId);';
            html += '    var prevChev=document.getElementById("bin-chevron-"+currentOpenBinId);';
            html += '    if(prev)prev.classList.remove("open");';
            html += '    if(prevChev)prevChev.classList.remove("open");';
            html += '  }';
            html += '  currentOpenBinId=binId;';
            html += '  el.classList.add("open");';
            html += '  if(chev)chev.classList.add("open");';
            html += '  if(binExpandCache[binId]){';
            html += '    renderBinItemsForm(binId,binExpandCache[binId]);';
            html += '    return;';
            html += '  }';
            html += '  el.innerHTML="<div class=\\"cycle-form\\"><div class=\\"cycle-status saving\\">Loading...</div></div>";';
            html += '  fetch(SUITELET_URL+"&action=cycle_bin_data&bin_id="+binId+"&location_id="+LOCATION_ID)';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data.success){';
            html += '        binExpandCache[binId]=data;';
            html += '        renderBinItemsForm(binId,data);';
            html += '      }else{';
            html += '        el.innerHTML="<div class=\\"cycle-form\\"><div class=\\"cycle-status error\\">"+data.message+"</div></div>";';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      el.innerHTML="<div class=\\"cycle-form\\"><div class=\\"cycle-status error\\">Error loading data</div></div>";';
            html += '    });';
            html += '}';

            // renderBinItemsForm — renders all items in the bin
            html += 'function renderBinItemsForm(binId,data){';
            html += '  var el=document.getElementById("bin-expand-"+binId);';
            html += '  if(!el)return;';
            html += '  var h="<div class=\\"cycle-form\\">";';
            html += '  if(!data.items||data.items.length===0){h+="<div class=\\"cycle-status\\">No items in bin</div></div>";el.innerHTML=h;return;}';
            html += '  data.items.forEach(function(item){';
            html += '    var uid=binId+"_"+item.itemId;';
            html += '    var saved=item.savedCount;';
            html += '    var hasInvDetail=item.isSerial||item.isLot;';
            html += '    var invNums=item.invNumbers||item.serials||[];';
            html += '    h+="<div class=\\"bin-item-section\\">";';
            html += '    h+="<div class=\\"bin-item-header\\">";';
            html += '    h+="<input type=\\"checkbox\\" class=\\"bin-item-select-cb\\" data-bin=\\""+binId+"\\" data-item=\\""+item.itemId+"\\" checked onclick=\\"event.stopPropagation()\\">";';
            html += '    h+="<span>"+item.itemName+"</span>";';
            html += '    if(item.isSerial) h+=" <span class=\\"cc-sn\\">Serial</span>";';
            html += '    else if(item.isLot) h+=" <span class=\\"cc-sn\\">Lot</span>";';
            html += '    h+="</div>";';
            html += '    h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">System Qty</span><span class=\\"cycle-value\\">"+item.onHand+"</span></div>";';
            html += '    if(hasInvDetail&&invNums.length>0){';
            html += '      h+="<div class=\\"cycle-serial-section\\">";';
            html += '      h+="<div class=\\"cycle-label\\" style=\\"margin-bottom:8px\\">"+(item.isSerial?"Serial Numbers":"Lot Numbers")+"</div>";';
            html += '      var savedChecked=saved&&saved.checkedSerials?saved.checkedSerials:null;';
            html += '      invNums.forEach(function(s){';
            html += '        var num=s.number||s.serial||"";';
            html += '        var checked=savedChecked?savedChecked.indexOf(num)!==-1:true;';
            html += '        h+="<div class=\\"cycle-serial-row\\">";';
            html += '        h+="<input type=\\"checkbox\\" class=\\"cycle-serial-cb\\" data-item=\\""+uid+"\\" data-serial=\\""+num+"\\" data-invid=\\""+(s.id||"")+"\\" data-qty=\\""+(s.qty||1)+"\\" "+(checked?"checked":"")+" onchange=\\"updateBinSerialCount(\'"+uid+"\',"+item.onHand+")\\">";';
            html += '        h+="<span class=\\"cycle-serial-num\\">"+num+"</span>";';
            html += '        if(item.isLot) h+="<span class=\\"cycle-serial-bin\\">Qty: "+(s.qty||0)+"</span>";';
            html += '        h+="</div>";';
            html += '      });';
            html += '      h+="</div>";';
            // Add New Serial/Lot input section for bin tab (serial or lot items)
            html += '      if(item.isSerial||item.isLot){';
            html += '        var binAddLabel=item.isSerial?"Serial Numbers":"Lot Numbers";';
            html += '        var binAddPh=item.isSerial?"serial":"lot";';
            html += '        h+="<div class=\\"cycle-serial-add-section\\">";';
            html += '        h+="<div class=\\"cycle-label\\" style=\\"margin-bottom:8px\\">Add New "+binAddLabel+"</div>";';
            html += '        h+="<div class=\\"cycle-serial-add-row\\">";';
            html += '        h+="<input type=\\"text\\" id=\\"bin-new-serial-input-"+uid+"\\" class=\\"cycle-serial-input\\" placeholder=\\"Enter "+binAddPh+" number\\" onclick=\\"event.stopPropagation()\\" onkeydown=\\"if(event.key===\'Enter\'){event.preventDefault();addBinNewSerial(\'"+uid+"\',"+item.onHand+")}\\"> ";';
            html += '        h+="<button onclick=\\"event.stopPropagation();addBinNewSerial(\'"+uid+"\',"+item.onHand+")\\" class=\\"cycle-btn add-serial\\">Add</button>";';
            html += '        h+="</div>";';
            html += '        h+="<div id=\\"bin-new-serials-list-"+uid+"\\" class=\\"cycle-new-serials-list\\"></div>";';
            html += '        h+="</div>";';
            html += '      }';
            html += '      var initCount=0;';
            html += '      var binNewSerCount=(binNewSerialsStore[uid]||[]).length;';
            html += '      if(item.isSerial){initCount=(savedChecked?savedChecked.length:invNums.length)+binNewSerCount;}';
            html += '      else{invNums.forEach(function(s){var num=s.number||s.serial||"";var ck=savedChecked?savedChecked.indexOf(num)!==-1:true;if(ck)initCount+=(s.qty||0);});initCount+=binNewSerCount;}';
            html += '      h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Physical Count</span><span class=\\"cycle-value\\" id=\\"bin-phys-count-"+uid+"\\">"+initCount+"</span></div>";';
            html += '      var initVariance=initCount-item.onHand;';
            html += '    }else{';
            html += '      var savedPhys=saved?saved.physicalCount:"";';
            html += '      h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Physical Count</span><input type=\\"number\\" class=\\"cycle-count-input\\" id=\\"bin-phys-input-"+uid+"\\" value=\\""+savedPhys+"\\" min=\\"0\\" placeholder=\\"Enter count\\" onclick=\\"event.stopPropagation()\\" oninput=\\"updateBinVariance(\'"+uid+"\',"+item.onHand+")\\"></span></div>";';
            html += '      var initVariance=savedPhys!==""?(parseFloat(savedPhys)-item.onHand):"";';
            html += '    }';
            html += '    var varClass=initVariance===""?"zero":(initVariance<0?"negative":(initVariance>0?"positive":"zero"));';
            html += '    var varDisplay=initVariance===""?"-":initVariance;';
            html += '    h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Variance</span><span class=\\"cycle-value "+varClass+"\\" id=\\"bin-variance-"+uid+"\\">"+varDisplay+"</span></div>";';
            html += '    var initAdjust=initVariance===""?"":initVariance;';
            html += '    h+="<div class=\\"cycle-row\\"><span class=\\"cycle-label\\">Adjust Qty</span><input type=\\"number\\" class=\\"cycle-count-input\\" id=\\"bin-adjust-input-"+uid+"\\" value=\\""+initAdjust+"\\" placeholder=\\"Adjust qty\\" onclick=\\"event.stopPropagation()\\" oninput=\\"updateBinAdjustColor(\'"+uid+"\')\\"></span></div>";';
            html += '    h+="<div class=\\"cycle-actions\\">";';
            html += '    var hasInv=item.isSerial||item.isLot;';
            html += '    h+="<button class=\\"cycle-btn save\\" onclick=\\"event.stopPropagation();saveBinCount(\'"+binId+"\',\'"+item.itemId+"\',"+item.onHand+","+hasInv+")\\">Save Count</button>";';
            html += '    h+="<button class=\\"cycle-btn adjust\\" onclick=\\"event.stopPropagation();createBinAdjustment(\'"+binId+"\',\'"+item.itemId+"\',"+item.onHand+","+hasInv+")\\">Create Adjustment</button>";';
            html += '    h+="</div>";';
            html += '    h+="<div class=\\"cycle-status\\" id=\\"bin-status-"+uid+"\\"></div>";';
            html += '    h+="</div>";';
            html += '  });';
            html += '  h+="</div>";';
            html += '  el.innerHTML=h;';
            // Re-render new serial tags after DOM update
            html += '  data.items.forEach(function(item){';
            html += '    var uid=binId+"_"+item.itemId;';
            html += '    if((item.isSerial||item.isLot)&&binNewSerialsStore[uid]&&binNewSerialsStore[uid].length>0){renderBinNewSerialsList(uid,item.onHand);}';
            html += '  });';
            html += '}';

            // updateBinVariance
            html += 'function updateBinVariance(uid,systemQty){';
            html += '  var input=document.getElementById("bin-phys-input-"+uid);';
            html += '  var varEl=document.getElementById("bin-variance-"+uid);';
            html += '  var adjInput=document.getElementById("bin-adjust-input-"+uid);';
            html += '  if(!input||!varEl)return;';
            html += '  var val=input.value;';
            html += '  if(val===""||isNaN(val)){varEl.textContent="-";varEl.className="cycle-value zero";if(adjInput)adjInput.value="";return;}';
            html += '  var variance=parseFloat(val)-systemQty;';
            html += '  varEl.textContent=variance;';
            html += '  varEl.className="cycle-value "+(variance<0?"negative":(variance>0?"positive":"zero"));';
            html += '  if(adjInput){adjInput.value=variance;updateBinAdjustColor(uid);}';
            html += '}';

            // updateBinSerialCount — includes new serials from binNewSerialsStore
            html += 'function updateBinSerialCount(uid,systemQty){';
            html += '  var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+uid+"\']");';
            html += '  var count=0;';
            html += '  cbs.forEach(function(cb){if(cb.checked){var q=parseFloat(cb.getAttribute("data-qty"))||1;count+=q;}});';
            html += '  count+=(binNewSerialsStore[uid]||[]).length;';
            html += '  var physEl=document.getElementById("bin-phys-count-"+uid);';
            html += '  var varEl=document.getElementById("bin-variance-"+uid);';
            html += '  var adjInput=document.getElementById("bin-adjust-input-"+uid);';
            html += '  if(physEl)physEl.textContent=count;';
            html += '  if(varEl){';
            html += '    var variance=count-systemQty;';
            html += '    varEl.textContent=variance;';
            html += '    varEl.className="cycle-value "+(variance<0?"negative":(variance>0?"positive":"zero"));';
            html += '    if(adjInput){adjInput.value=variance;updateBinAdjustColor(uid);}';
            html += '  }';
            html += '}';

            // updateBinAdjustColor
            html += 'function updateBinAdjustColor(uid){';
            html += '  var adjInput=document.getElementById("bin-adjust-input-"+uid);';
            html += '  if(!adjInput)return;';
            html += '  var v=parseFloat(adjInput.value);';
            html += '  adjInput.style.borderColor=isNaN(v)||v===0?"#e5e7eb":(v<0?"#dc2626":"#059669");';
            html += '  adjInput.style.color=isNaN(v)||v===0?"#1a365d":(v<0?"#dc2626":"#059669");';
            html += '}';

            // getBinCheckedSerials
            html += 'function getBinCheckedSerials(uid){';
            html += '  var serials=[];';
            html += '  var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+uid+"\']");';
            html += '  cbs.forEach(function(cb){if(cb.checked)serials.push(cb.getAttribute("data-serial"))});';
            html += '  return serials;';
            html += '}';

            // saveBinCount
            html += 'function saveBinCount(binId,itemId,systemQty,isSerial){';
            html += '  var uid=binId+"_"+itemId;';
            html += '  var statusEl=document.getElementById("bin-status-"+uid);';
            html += '  if(statusEl){statusEl.textContent="Saving...";statusEl.className="cycle-status saving";}';
            html += '  var physicalCount,checkedSerials=[];';
            html += '  if(isSerial){';
            html += '    checkedSerials=getBinCheckedSerials(uid);';
            html += '    var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+uid+"\']");';
            html += '    physicalCount=0;';
            html += '    cbs.forEach(function(cb){if(cb.checked){physicalCount+=parseFloat(cb.getAttribute("data-qty"))||1;}});';
            html += '  }else{';
            html += '    var input=document.getElementById("bin-phys-input-"+uid);';
            html += '    physicalCount=input?parseFloat(input.value)||0:0;';
            html += '  }';
            html += '  var variance=physicalCount-systemQty;';
            html += '  var body={itemId:itemId,binId:binId,locationId:LOCATION_ID,physicalCount:physicalCount,systemQty:systemQty,variance:variance,isSerial:isSerial,checkedSerials:checkedSerials};';
            html += '  fetch(SUITELET_URL+"&action=cycle_save_count",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data.success){';
            html += '        if(statusEl){statusEl.textContent="Count saved";statusEl.className="cycle-status success";}';
            html += '      }else{';
            html += '        if(statusEl){statusEl.textContent=data.message||"Save failed";statusEl.className="cycle-status error";}';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      if(statusEl){statusEl.textContent="Error saving";statusEl.className="cycle-status error";}';
            html += '    });';
            html += '}';

            // getBinUncheckedInvDetails — returns unchecked inv numbers with id and qty for bin adjustments
            html += 'function getBinUncheckedInvDetails(uid){';
            html += '  var items=[];';
            html += '  var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+uid+"\']");';
            html += '  cbs.forEach(function(cb){if(!cb.checked)items.push({number:cb.getAttribute("data-serial"),id:cb.getAttribute("data-invid"),qty:parseFloat(cb.getAttribute("data-qty"))||1})});';
            html += '  return items;';
            html += '}';

            // binNewSerialsStore — global store for new serials in bin tab { uid: [{number:'SN001'},...] }
            html += 'var binNewSerialsStore={};';
            html += 'function addBinNewSerial(uid,systemQty){';
            html += '  var inp=document.getElementById("bin-new-serial-input-"+uid);';
            html += '  if(!inp)return;';
            html += '  var val=inp.value.trim();';
            html += '  if(!val){alert("Enter a serial number.");return;}';
            html += '  if(!binNewSerialsStore[uid])binNewSerialsStore[uid]=[];';
            html += '  var dup=false;';
            html += '  binNewSerialsStore[uid].forEach(function(s){if(s.number===val)dup=true;});';
            html += '  if(!dup){var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+uid+"\']");cbs.forEach(function(cb){if(cb.getAttribute("data-serial")===val)dup=true;});}';
            html += '  if(dup){alert("Serial number already exists.");return;}';
            html += '  binNewSerialsStore[uid].push({number:val});';
            html += '  console.log("[addBinNewSerial] Added serial="+val+" for uid="+uid+", store now:",JSON.stringify(binNewSerialsStore[uid]));';
            html += '  inp.value="";';
            html += '  renderBinNewSerialsList(uid,systemQty);';
            html += '  updateBinSerialCount(uid,systemQty);';
            html += '}';
            html += 'function removeBinNewSerial(uid,index,systemQty){';
            html += '  if(binNewSerialsStore[uid])binNewSerialsStore[uid].splice(index,1);';
            html += '  renderBinNewSerialsList(uid,systemQty);';
            html += '  updateBinSerialCount(uid,systemQty);';
            html += '}';
            html += 'function renderBinNewSerialsList(uid,systemQty){';
            html += '  var el=document.getElementById("bin-new-serials-list-"+uid);';
            html += '  if(!el)return;';
            html += '  var arr=binNewSerialsStore[uid]||[];';
            html += '  var h="";';
            html += '  arr.forEach(function(s,i){';
            html += '    h+="<span class=\\"cycle-new-serial-tag\\">"+s.number+" <a class=\\"remove-serial\\" onclick=\\"event.stopPropagation();removeBinNewSerial(\'"+uid+"\',"+i+","+systemQty+")\\">&times;</a></span>";';
            html += '  });';
            html += '  el.innerHTML=h;';
            html += '}';
            html += 'function getBinNewSerials(uid){';
            html += '  return binNewSerialsStore[uid]||[];';
            html += '}';

            // createBinAdjustment
            html += 'function createBinAdjustment(binId,itemId,systemQty,isSerial){';
            html += '  var uid=binId+"_"+itemId;';
            html += '  var adjInput=document.getElementById("bin-adjust-input-"+uid);';
            html += '  if(!adjInput||adjInput.value===""||isNaN(adjInput.value)){alert("Enter an adjust quantity.");return;}';
            html += '  var adjustQty=parseFloat(adjInput.value);';
            html += '  if(adjustQty===0){alert("Adjust quantity is zero.");return;}';
            html += '  var checkedSerials=isSerial?getBinCheckedSerials(uid):[];';
            html += '  var uncheckedInv=isSerial?getBinUncheckedInvDetails(uid):[];';
            html += '  var physicalCount=0;';
            html += '  if(isSerial){var cbs=document.querySelectorAll(".cycle-serial-cb[data-item=\'"+uid+"\']");cbs.forEach(function(cb){if(cb.checked){physicalCount+=parseFloat(cb.getAttribute("data-qty"))||1;}});}';
            html += '  else{var inp=document.getElementById("bin-phys-input-"+uid);physicalCount=inp?parseFloat(inp.value)||0:0;}';
            html += '  if(!confirm("Create Inventory Adjustment?\\nItem: "+itemId+"\\nAdjust Qty: "+adjustQty+"\\nThis will adjust inventory in NetSuite."))return;';
            html += '  var statusEl=document.getElementById("bin-status-"+uid);';
            html += '  if(statusEl){statusEl.textContent="Creating adjustment...";statusEl.className="cycle-status saving";}';
            html += '  var body={itemId:itemId,locationId:LOCATION_ID,physicalCount:physicalCount,systemQty:systemQty,variance:adjustQty,isSerial:isSerial,checkedSerials:checkedSerials,uncheckedInv:uncheckedInv,binId:binId,newSerials:getBinNewSerials(uid)};';
            html += '  console.log("[createBinAdjustment] uid="+uid+", adjustQty="+adjustQty+", binId="+binId+", uncheckedInv="+uncheckedInv.length+", newSerials="+body.newSerials.length,body);';
            html += '  fetch(SUITELET_URL+"&action=cycle_create_adjustment",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})';
            html += '    .then(function(r){return r.json()})';
            html += '    .then(function(data){';
            html += '      if(data._debug){console.log("BIN-ADJ _debug:",data._debug);}';
            html += '      if(data.success){';
            html += '        if(statusEl){statusEl.innerHTML="Adjustment #"+data.adjustmentId+" created <a href=\\""+data.adjustmentUrl+"\\" target=\\"_blank\\" onclick=\\"event.stopPropagation()\\" style=\\"color:#2563eb;text-decoration:underline\\">View in NetSuite</a>";statusEl.className="cycle-status success";}';
            html += '        delete binExpandCache[binId];';
            html += '      }else{';
            html += '        if(statusEl){statusEl.textContent=data.message||"Adjustment failed";statusEl.className="cycle-status error";}';
            html += '      }';
            html += '    }).catch(function(err){';
            html += '      if(statusEl){statusEl.textContent="Error creating adjustment";statusEl.className="cycle-status error";}';
            html += '    });';
            html += '}';

            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        // ==================== CYCLE COUNT DATA & ACTIONS ====================
        function getCycleItemData(response, params) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var itemId = params.item_id;
                var locationId = params.location_id;
                if (!itemId || !locationId) {
                    response.write(JSON.stringify({success: false, message: 'Missing item_id or location_id'}));
                    return;
                }

                // Single inventorybalance search — gets bins AND inventory numbers together
                var bins = [];
                var invNumbers = [];
                var binMap = {};
                search.create({
                    type: 'inventorybalance',
                    filters: [
                        ['item', 'anyof', itemId],
                        'AND',
                        ['location', 'anyof', locationId],
                        'AND',
                        ['onhand', 'greaterthan', '0']
                    ],
                    columns: [
                        search.createColumn({name: 'inventorynumber', join: 'inventorynumber', sort: search.Sort.ASC}),
                        search.createColumn({name: 'internalid', join: 'inventorynumber'}),
                        'binnumber',
                        'onhand',
                        'available',
                        'status'
                    ]
                }).run().each(function(r) {
                    var binName = r.getText('binnumber') || 'Unassigned';
                    var binId = r.getValue('binnumber');
                    var onHand = r.getValue('onhand');
                    // Build bin totals
                    if (!binMap[binName]) {
                        binMap[binName] = {bin: binName, binId: binId, onHand: 0, status: r.getText('status') || 'Available'};
                    }
                    binMap[binName].onHand += parseFloat(onHand) || 0;
                    // Collect inventory numbers
                    var invNum = r.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                    var invId = r.getValue({name: 'internalid', join: 'inventorynumber'});
                    if (invNum && invId) {
                        invNumbers.push({
                            number: invNum,
                            id: invId,
                            bin: binName,
                            qty: parseFloat(onHand) || 0
                        });
                    }
                    return true;
                });
                for (var bk in binMap) { bins.push(binMap[bk]); }

                // Fetch ALL bins for this location and merge with item bins
                var allBins = [];
                try {
                    search.create({
                        type: 'bin',
                        filters: [['location', 'anyof', locationId], 'AND', ['inactive', 'is', 'F']],
                        columns: [
                            search.createColumn({name: 'binnumber', sort: search.Sort.ASC})
                        ]
                    }).run().each(function(r) {
                        allBins.push({binId: r.id, bin: r.getValue('binnumber')});
                        return allBins.length < 1000;
                    });
                } catch(binErr) {
                    log.debug('getCycleItemData - Bin Search', binErr.message);
                }

                // Merge: item bins keep their onHand, other location bins get onHand=0
                if (allBins.length > 0) {
                    var itemBinMap = {};
                    bins.forEach(function(b) { itemBinMap[String(b.binId)] = b; });
                    var mergedBins = [];
                    allBins.forEach(function(ab) {
                        if (itemBinMap[String(ab.binId)]) {
                            mergedBins.push(itemBinMap[String(ab.binId)]);
                        } else {
                            mergedBins.push({bin: ab.bin, binId: ab.binId, onHand: 0, status: ''});
                        }
                    });
                    bins = mergedBins;
                }

                // Detect item type: use search columns as primary, inventory numbers as fallback
                var isSerial = false;
                var isLot = false;
                search.create({
                    type: 'item',
                    filters: [['internalid', 'anyof', itemId]],
                    columns: ['isserialitem', 'islotitem']
                }).run().each(function(r) {
                    var serVal = r.getValue('isserialitem');
                    var lotVal = r.getValue('islotitem');
                    isSerial = serVal === true || serVal === 'T' || String(serVal) === 'true';
                    isLot = lotVal === true || lotVal === 'T' || String(lotVal) === 'true';
                    if (!isSerial && !isLot) {
                        var serText = r.getText('isserialitem') || '';
                        var lotText = r.getText('islotitem') || '';
                        if (serText.toLowerCase() === 'yes') isSerial = true;
                        if (lotText.toLowerCase() === 'yes') isLot = true;
                    }
                    log.debug('getCycleItemData - Item Type', 'itemId=' + itemId + ', isserialitem=' + JSON.stringify(serVal) + ', islotitem=' + JSON.stringify(lotVal) + ', isSerial=' + isSerial + ', isLot=' + isLot);
                    return false;
                });

                // Fallback: if columns didn't detect but inventory numbers exist, item IS lot or serial
                if (!isSerial && !isLot && invNumbers.length > 0) {
                    var allQtyOne = true;
                    invNumbers.forEach(function(n) { if (n.qty !== 1) allQtyOne = false; });
                    if (allQtyOne && invNumbers.length > 1) {
                        isSerial = true;
                    } else {
                        isLot = true;
                    }
                    log.debug('getCycleItemData - Fallback', 'itemId=' + itemId + ', detected via invNumbers: isSerial=' + isSerial + ', isLot=' + isLot);
                }

                // Saved count from cache
                var savedCount = getSession('cycle_count_' + locationId + '_' + itemId);

                response.write(JSON.stringify({
                    success: true,
                    isSerial: isSerial,
                    isLot: isLot,
                    bins: bins,
                    invNumbers: invNumbers,
                    serials: invNumbers, // backward compat
                    savedCount: savedCount
                }));
            } catch(e) {
                log.error('getCycleItemData Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        function getCycleBinData(response, params) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var binId = params.bin_id;
                var locationId = params.location_id;
                if (!binId || !locationId) {
                    response.write(JSON.stringify({success: false, message: 'Missing bin_id or location_id'}));
                    return;
                }

                var items = [];
                search.create({
                    type: 'inventorybalance',
                    filters: [
                        ['binnumber', 'anyof', binId],
                        'AND',
                        ['location', 'anyof', locationId],
                        'AND',
                        ['onhand', 'greaterthan', '0']
                    ],
                    columns: [
                        search.createColumn({name: 'item', summary: search.Summary.GROUP}),
                        search.createColumn({name: 'onhand', summary: search.Summary.SUM})
                    ]
                }).run().each(function(r) {
                    var itemId = r.getValue({name: 'item', summary: search.Summary.GROUP});
                    var itemName = r.getText({name: 'item', summary: search.Summary.GROUP}) || '';
                    var onHand = parseInt(r.getValue({name: 'onhand', summary: search.Summary.SUM})) || 0;

                    // Search inventory numbers always (don't gate on isSerial/isLot)
                    var invNumbers = [];
                    search.create({
                        type: 'inventorybalance',
                        filters: [
                            ['item', 'anyof', itemId],
                            'AND',
                            ['binnumber', 'anyof', binId],
                            'AND',
                            ['location', 'anyof', locationId],
                            'AND',
                            ['onhand', 'greaterthan', '0']
                        ],
                        columns: [
                            search.createColumn({name: 'inventorynumber', join: 'inventorynumber', sort: search.Sort.ASC}),
                            search.createColumn({name: 'internalid', join: 'inventorynumber'}),
                            'onhand'
                        ]
                    }).run().each(function(sr) {
                        var invNum = sr.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                        var invId = sr.getValue({name: 'internalid', join: 'inventorynumber'});
                        if (invNum && invId) {
                            invNumbers.push({
                                number: invNum,
                                id: invId,
                                qty: parseFloat(sr.getValue('onhand')) || 0
                            });
                        }
                        return invNumbers.length < 200;
                    });

                    // Detect item type: columns primary, inventory numbers fallback
                    var isSerial = false;
                    var isLot = false;
                    search.create({
                        type: 'item',
                        filters: [['internalid', 'anyof', itemId]],
                        columns: ['isserialitem', 'islotitem']
                    }).run().each(function(ir) {
                        var serVal = ir.getValue('isserialitem');
                        var lotVal = ir.getValue('islotitem');
                        isSerial = serVal === true || serVal === 'T' || String(serVal) === 'true';
                        isLot = lotVal === true || lotVal === 'T' || String(lotVal) === 'true';
                        if (!isSerial && !isLot) {
                            var serText = ir.getText('isserialitem') || '';
                            var lotText = ir.getText('islotitem') || '';
                            if (serText.toLowerCase() === 'yes') isSerial = true;
                            if (lotText.toLowerCase() === 'yes') isLot = true;
                        }
                        return false;
                    });
                    if (!isSerial && !isLot && invNumbers.length > 0) {
                        var allOne = true;
                        invNumbers.forEach(function(n) { if (n.qty !== 1) allOne = false; });
                        isSerial = (allOne && invNumbers.length > 1);
                        isLot = !isSerial;
                    }

                    var savedCount = getSession('cycle_bin_count_' + locationId + '_' + binId + '_' + itemId);

                    items.push({
                        itemId: itemId,
                        itemName: itemName,
                        onHand: onHand,
                        isSerial: isSerial,
                        isLot: isLot,
                        invNumbers: invNumbers,
                        serials: invNumbers, // backward compat
                        savedCount: savedCount
                    });
                    return items.length < 100;
                });

                response.write(JSON.stringify({success: true, items: items}));
            } catch(e) {
                log.error('getCycleBinData Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        function handleSaveCycleCount(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var body = JSON.parse(request.body);
                var key = body.binId
                    ? 'cycle_bin_count_' + body.locationId + '_' + body.binId + '_' + body.itemId
                    : 'cycle_count_' + body.locationId + '_' + body.itemId;
                setSession(key, {
                    itemId: body.itemId,
                    locationId: body.locationId,
                    physicalCount: body.physicalCount,
                    systemQty: body.systemQty,
                    variance: body.variance,
                    isSerial: body.isSerial,
                    checkedSerials: body.checkedSerials || [],
                    savedAt: new Date().toISOString()
                });
                response.write(JSON.stringify({success: true}));
            } catch(e) {
                log.error('handleSaveCycleCount Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        function handleCreateAdjustment(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var body = JSON.parse(request.body);
                var itemId = body.itemId;
                var locationId = body.locationId;
                var variance = body.variance;
                var uncheckedInv = body.uncheckedInv || [];
                var newSerials = body.newSerials || [];

                log.debug('handleCreateAdjustment - Input', 'itemId=' + itemId + ', locationId=' + locationId + ', variance=' + variance + ', uncheckedInv=' + uncheckedInv.length + ', newSerials=' + newSerials.length + ', binId=' + (body.binId || '') + ', body.newSerials=' + JSON.stringify(newSerials));

                if (!variance || variance === 0) {
                    response.write(JSON.stringify({success: false, message: 'No variance to adjust'}));
                    return;
                }

                var today = new Date();
                var dateStr = (today.getMonth() + 1) + '/' + today.getDate() + '/' + today.getFullYear();

                // Get subsidiary from location
                var subsidiaryId = '';
                try {
                    var locRec = record.load({type: record.Type.LOCATION, id: locationId});
                    subsidiaryId = locRec.getValue('subsidiary');
                } catch(locErr) {
                    log.error('handleCreateAdjustment - Location Load', locErr.message);
                }

                // Get account and class from item record
                var itemAccount = '';
                var itemClass = '';
                try {
                    var itemLookup = search.lookupFields({
                        type: search.Type.ITEM,
                        id: itemId,
                        columns: ['expenseaccount', 'class']
                    });
                    if (itemLookup.expenseaccount && itemLookup.expenseaccount.length > 0) {
                        itemAccount = itemLookup.expenseaccount[0].value;
                    }
                    if (itemLookup['class'] && itemLookup['class'].length > 0) {
                        itemClass = itemLookup['class'][0].value;
                    }
                } catch(itemLookupErr) {
                    log.debug('handleCreateAdjustment - Item Lookup', itemLookupErr.message);
                }

                // Fallback: if no class from item, get from recent transaction or first classification
                if (!itemClass) {
                    try {
                        search.create({
                            type: 'transaction',
                            filters: [['item', 'anyof', itemId], 'AND', ['class', 'noneof', '@NONE@']],
                            columns: [search.createColumn({name: 'class', sort: search.Sort.DESC})]
                        }).run().each(function(r) { itemClass = r.getValue('class'); return false; });
                    } catch(e) {}
                }
                if (!itemClass) {
                    try {
                        search.create({
                            type: 'classification',
                            columns: ['internalid'],
                            filters: subsidiaryId ? [['subsidiary', 'anyof', subsidiaryId]] : []
                        }).run().each(function(r) { itemClass = r.getValue('internalid'); return false; });
                    } catch(e) {}
                }

                var _d = []; // debug log collector
                var adjRec = record.create({type: 'inventoryadjustment', isDynamic: true});
                if (subsidiaryId) {
                    adjRec.setValue({fieldId: 'subsidiary', value: subsidiaryId});
                }
                adjRec.setValue({fieldId: 'adjlocation', value: locationId});
                if (itemAccount) {
                    adjRec.setValue({fieldId: 'account', value: itemAccount});
                }
                if (itemClass) {
                    adjRec.setValue({fieldId: 'class', value: itemClass});
                }
                adjRec.setValue({fieldId: 'memo', value: 'WMS Cycle Count - ' + dateStr});
                _d.push('[0] Header: subsidiary=' + subsidiaryId + ', loc=' + locationId + ', account=' + itemAccount + ', class=' + itemClass);

                // Build inventory number list — prefer uncheckedInv from client (has IDs already)
                var invNumbers = [];
                var binRows = [];
                var isSerialOrLot = (uncheckedInv && uncheckedInv.length > 0) || (newSerials && newSerials.length > 0);
                var binId = body.binId || '';
                if (uncheckedInv && uncheckedInv.length > 0) {
                    // Use uncheckedInv directly — the client UI already has serial IDs
                    uncheckedInv.forEach(function(u) {
                        if (u.id) {
                            invNumbers.push({
                                name: u.number || '',
                                id: u.id,
                                qty: parseFloat(u.qty) || 1,
                                binId: u.binId || ''
                            });
                        }
                    });
                    _d.push('[1] Using uncheckedInv directly: count=' + invNumbers.length + ', variance=' + variance);
                }

                // Fallback: search inventorybalance if no uncheckedInv data and no newSerials
                if (invNumbers.length === 0 && newSerials.length === 0) {
                    var rawCount = 0;
                    search.create({
                        type: 'inventorybalance',
                        filters: [
                            ['item', 'anyof', itemId], 'AND',
                            ['location', 'anyof', locationId], 'AND',
                            ['onhand', 'greaterthan', '0']
                        ],
                        columns: [
                            search.createColumn({name: 'inventorynumber', join: 'inventorynumber'}),
                            search.createColumn({name: 'internalid', join: 'inventorynumber'}),
                            'onhand',
                            'binnumber'
                        ]
                    }).run().each(function(r) {
                        rawCount++;
                        var invName = r.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                        var invId = r.getValue({name: 'internalid', join: 'inventorynumber'});
                        var rowBin = r.getValue('binnumber') || '';
                        var rowQty = parseFloat(r.getValue('onhand')) || 0;
                        if (invName && invId) {
                            invNumbers.push({name: invName, id: invId, qty: rowQty, binId: rowBin});
                        } else if (rowBin) {
                            binRows.push({binId: rowBin, qty: rowQty});
                        }
                        return true;
                    });
                    _d.push('[1] Search: item=' + itemId + ', rawRows=' + rawCount + ', invNumbers=' + invNumbers.length + ', binRows=' + binRows.length + ', variance=' + variance);
                }

                if (invNumbers.length > 0) {
                    _d.push('[1a] InvNumbers: ' + JSON.stringify(invNumbers));
                }

                _d.push('[PATH-DECISION] invNumbers=' + invNumbers.length + ', newSerials=' + newSerials.length + ', binRows=' + binRows.length + ', binId=' + binId + ', isSerialOrLot=' + isSerialOrLot + ', variance=' + variance);
                var pathName = (invNumbers.length > 0 && newSerials.length > 0) ? 'MIXED' :
                    (invNumbers.length > 0) ? 'ISSUE_ONLY' :
                    (newSerials.length > 0) ? 'RECEIPT_ONLY' :
                    (binRows.length > 0 || binId) ? 'BIN_MANAGED' : 'PLAIN';
                _d.push('[PATH] → ' + pathName);
                log.debug('handleCreateAdjustment - PATH', pathName + ' | invNumbers=' + invNumbers.length + ', newSerials=' + newSerials.length + ', binRows=' + binRows.length + ', binId=' + binId + ', variance=' + variance);

                adjRec.selectNewLine({sublistId: 'inventory'});
                adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: itemId});
                adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'location', value: locationId});
                if (itemClass && !adjRec.getCurrentSublistValue({sublistId: 'inventory', fieldId: 'class'})) {
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'class', value: itemClass});
                }

                if (invNumbers.length > 0 && newSerials.length > 0) {
                    // MIXED: both issue (remove) and receipt (add) — need separate inventory lines
                    var issueQty = 0;
                    invNumbers.forEach(function(inv) { issueQty += (inv.qty || 1); });
                    var receiptQty = newSerials.length;
                    var targetBin = binId;
                    _d.push('[2] MIXED path: issueQty=' + issueQty + ', receiptQty=' + receiptQty + ', variance=' + variance);

                    // Line 1: Negative adjustment — issue unchecked serials
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: -issueQty});
                    var invDetailIssue = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});
                    var ecI = invDetailIssue.getLineCount({sublistId: 'inventoryassignment'});
                    for (var riI = ecI - 1; riI >= 0; riI--) {
                        invDetailIssue.removeLine({sublistId: 'inventoryassignment', line: riI});
                    }
                    invNumbers.forEach(function(inv) {
                        if (!inv.id) return;
                        var qty = inv.qty || 1;
                        invDetailIssue.selectNewLine({sublistId: 'inventoryassignment'});
                        invDetailIssue.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', value: inv.id});
                        invDetailIssue.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: qty});
                        if (inv.binId) {
                            invDetailIssue.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: inv.binId});
                        }
                        invDetailIssue.commitLine({sublistId: 'inventoryassignment'});
                        _d.push('[6] Issued: id=' + inv.id + ', name=' + inv.name + ', qty=' + qty + ', bin=' + inv.binId);
                    });
                    adjRec.commitLine({sublistId: 'inventory'});
                    _d.push('[7a] Issue line committed');

                    // Line 2: Positive adjustment — receipt new serials
                    adjRec.selectNewLine({sublistId: 'inventory'});
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: itemId});
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'location', value: locationId});
                    if (itemClass) {
                        try { adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'class', value: itemClass}); } catch(ce) {}
                    }
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: receiptQty});
                    var invDetailReceipt = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});
                    var ecR = invDetailReceipt.getLineCount({sublistId: 'inventoryassignment'});
                    _d.push('[4] Receipt auto-lines=' + ecR);
                    for (var ni = 0; ni < newSerials.length; ni++) {
                        if (!newSerials[ni].number) continue;
                        if (ni < ecR) {
                            invDetailReceipt.selectLine({sublistId: 'inventoryassignment', line: ni});
                        } else {
                            invDetailReceipt.selectNewLine({sublistId: 'inventoryassignment'});
                        }
                        invDetailReceipt.setCurrentSublistText({sublistId: 'inventoryassignment', fieldId: 'receiptinventorynumber', text: newSerials[ni].number});
                        invDetailReceipt.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: 1});
                        if (targetBin) {
                            invDetailReceipt.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: targetBin});
                        }
                        invDetailReceipt.commitLine({sublistId: 'inventoryassignment'});
                        _d.push('[6] Receipt new serial: name=' + newSerials[ni].number + ', bin=' + targetBin);
                    }
                    // Remove extra auto-populated lines beyond our serials
                    var finalEcR = invDetailReceipt.getLineCount({sublistId: 'inventoryassignment'});
                    for (var rx = finalEcR - 1; rx >= newSerials.length; rx--) {
                        invDetailReceipt.removeLine({sublistId: 'inventoryassignment', line: rx});
                    }
                    _d.push('[7] MIXED SUMMARY: issueQty=' + issueQty + ', receiptQty=' + receiptQty + ', finalReceiptLines=' + invDetailReceipt.getLineCount({sublistId: 'inventoryassignment'}));

                } else if (invNumbers.length > 0) {
                    // ISSUE ONLY: remove existing serials (negative adjustment)
                    var targetBin = binId;
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: variance});
                    _d.push('[2] adjustqtyby=' + variance + ' (issue-only path, unchecked=' + invNumbers.length + ')');

                    var invDetail = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});
                    var ec = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                    _d.push('[4] Existing assignment lines=' + ec);
                    for (var ri = ec - 1; ri >= 0; ri--) {
                        invDetail.removeLine({sublistId: 'inventoryassignment', line: ri});
                    }
                    _d.push('[5] After removeLine=' + invDetail.getLineCount({sublistId: 'inventoryassignment'}));

                    var assignedCount = 0;
                    var assignedTotal = 0;
                    invNumbers.forEach(function(inv) {
                        if (!inv.id) return;
                        var qty = inv.qty || 1;
                        invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', value: inv.id});
                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: qty});
                        if (inv.binId) {
                            invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: inv.binId});
                        }
                        invDetail.commitLine({sublistId: 'inventoryassignment'});
                        assignedCount++;
                        assignedTotal += qty;
                        _d.push('[6] Issued: id=' + inv.id + ', name=' + inv.name + ', qty=' + qty + ', bin=' + inv.binId);
                    });
                    _d.push('[7] ISSUE SUMMARY: lines=' + assignedCount + ', issuedTotal=' + assignedTotal + ', finalLines=' + invDetail.getLineCount({sublistId: 'inventoryassignment'}));

                } else if (newSerials.length > 0) {
                    // RECEIPT ONLY: add new serials (positive adjustment)
                    var targetBin = binId;
                    _d.push('[2-pre] RECEIPT_ONLY: about to set adjustqtyby=' + newSerials.length + ', targetBin=' + targetBin);
                    try {
                        adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: newSerials.length});
                        _d.push('[2] adjustqtyby=' + newSerials.length + ' (receipt-only path, newSerials=' + newSerials.length + ') — OK');
                    } catch(e2) {
                        _d.push('[2-ERROR] setAdjustQtyBy FAILED: ' + e2.message);
                        log.error('RECEIPT_ONLY setAdjustQtyBy', e2.message);
                        throw e2;
                    }

                    var invDetail = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});
                    var ec = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                    _d.push('[4] Auto-populated receipt lines=' + ec);

                    // Fill auto-populated lines (do NOT remove them)
                    for (var ni = 0; ni < newSerials.length; ni++) {
                        if (!newSerials[ni].number) continue;
                        _d.push('[5] Processing newSerial[' + ni + ']=' + newSerials[ni].number + ', ec=' + ec);
                        try {
                            if (ni < ec) {
                                invDetail.selectLine({sublistId: 'inventoryassignment', line: ni});
                                _d.push('[5a] selectLine(' + ni + ') — OK');
                            } else {
                                invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                _d.push('[5a] selectNewLine — OK');
                            }
                        } catch(e5a) {
                            _d.push('[5a-ERROR] select line FAILED: ' + e5a.message);
                            log.error('RECEIPT_ONLY selectLine', e5a.message);
                            throw e5a;
                        }
                        try {
                            invDetail.setCurrentSublistText({sublistId: 'inventoryassignment', fieldId: 'receiptinventorynumber', text: newSerials[ni].number});
                            _d.push('[5b] receiptinventorynumber=' + newSerials[ni].number + ' — OK');
                        } catch(e5b) {
                            _d.push('[5b-ERROR] receiptinventorynumber FAILED: ' + e5b.message);
                            log.error('RECEIPT_ONLY receiptinventorynumber', e5b.message);
                            throw e5b;
                        }
                        try {
                            invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: 1});
                            _d.push('[5c] quantity=1 — OK');
                        } catch(e5c) {
                            _d.push('[5c-ERROR] quantity FAILED: ' + e5c.message);
                            log.error('RECEIPT_ONLY quantity', e5c.message);
                            throw e5c;
                        }
                        if (targetBin) {
                            try {
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: targetBin});
                                _d.push('[5d] binnumber=' + targetBin + ' — OK');
                            } catch(e5d) {
                                _d.push('[5d-ERROR] binnumber FAILED: ' + e5d.message);
                                log.error('RECEIPT_ONLY binnumber', e5d.message);
                                throw e5d;
                            }
                        }
                        try {
                            invDetail.commitLine({sublistId: 'inventoryassignment'});
                            _d.push('[6] Receipt new serial: name=' + newSerials[ni].number + ', bin=' + targetBin + ' — COMMITTED OK');
                        } catch(e6) {
                            _d.push('[6-ERROR] commitLine FAILED: ' + e6.message);
                            log.error('RECEIPT_ONLY commitLine', e6.message);
                            throw e6;
                        }
                    }
                    // Remove extra auto-populated lines beyond our serials
                    var finalEc = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                    _d.push('[7-pre] finalEc=' + finalEc + ', expected=' + newSerials.length + ', removing extras from ' + (finalEc-1) + ' down to ' + newSerials.length);
                    for (var rx = finalEc - 1; rx >= newSerials.length; rx--) {
                        invDetail.removeLine({sublistId: 'inventoryassignment', line: rx});
                    }
                    _d.push('[7] RECEIPT SUMMARY: newSerials=' + newSerials.length + ', finalLines=' + invDetail.getLineCount({sublistId: 'inventoryassignment'}));

                } else if (binRows.length > 0 || binId) {
                    // Bin-managed items (non-serial/lot) — manually configure inventorydetail with bin
                    var targetBin = binId || (binRows.length > 0 ? binRows[0].binId : '');
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: variance});
                    _d.push('[2] bin-managed path: targetBin=' + targetBin + ', variance=' + variance);

                    var invDetail2 = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});

                    var ec2 = invDetail2.getLineCount({sublistId: 'inventoryassignment'});
                    _d.push('[4] Existing assignment lines=' + ec2);
                    for (var ri2 = ec2 - 1; ri2 >= 0; ri2--) {
                        invDetail2.removeLine({sublistId: 'inventoryassignment', line: ri2});
                    }

                    if (targetBin) {
                        invDetail2.selectNewLine({sublistId: 'inventoryassignment'});
                        invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: targetBin});
                        invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: variance});
                        invDetail2.commitLine({sublistId: 'inventoryassignment'});
                        _d.push('[6] Added bin assignment: bin=' + targetBin + ', qty=' + variance);
                    }

                    _d.push('[7] finalLines=' + invDetail2.getLineCount({sublistId: 'inventoryassignment'}));

                } else {
                    // Plain item — no inventorydetail needed
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: variance});
                    _d.push('[2] No invNumbers, no bins — adjustqtyby=' + variance + ' (plain item path)');
                }

                // For mixed case: issue line already committed inside the block, this commits the receipt line
                // For all other cases: this commits the single inventory line
                _d.push('[8] About to commitLine...');
                adjRec.commitLine({sublistId: 'inventory', ignoreMandatoryFields: true});
                _d.push('[9] commitLine SUCCESS');

                _d.push('[10] About to save... lineCount=' + adjRec.getLineCount({sublistId:'inventory'}) + ', Header class=' + adjRec.getValue({fieldId:'class'}));
                log.debug('handleCreateAdjustment - PRE-SAVE', JSON.stringify(_d));
                var adjId = adjRec.save({ignoreMandatoryFields: true});
                _d.push('[11] SAVED adjId=' + adjId);

                var cacheKey = 'cycle_count_' + locationId + '_' + itemId;
                setSession(cacheKey, null);

                var adjUrl = url.resolveRecord({recordType: 'inventoryadjustment', recordId: adjId, isEditMode: false});
                response.write(JSON.stringify({success: true, adjustmentId: adjId, adjustmentUrl: adjUrl, _debug: _d}));
            } catch(e) {
                log.error('handleCreateAdjustment Error', e.message + ' | DEBUG: ' + JSON.stringify(_d));
                response.write(JSON.stringify({success: false, message: e.message, _debug: _d}));
            }
        }

        function handleSaveCycleRecord(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var body = JSON.parse(request.body);
                var locationId = body.locationId;
                var lines = body.lines || [];

                log.debug('handleSaveCycleRecord - Input', 'locationId=' + locationId + ', lines=' + lines.length);
                lines.forEach(function(ln, idx) {
                    log.debug('handleSaveCycleRecord - Line[' + idx + ']', 'itemId=' + ln.itemId + ', physCnt=' + ln.physicalCount + ', variance=' + ln.variance + ', adjQty=' + ln.adjustQty + ', isSer=' + ln.isSerial + ', checkedSer=' + (ln.checkedSerials ? ln.checkedSerials.length : 0) + ', newSer=' + (ln.newSerials ? ln.newSerials.length : 0) + ', binId=' + (ln.binId || ''));
                });

                if (!locationId || lines.length === 0) {
                    response.write(JSON.stringify({success: false, message: 'No location or lines provided'}));
                    return;
                }

                // Get subsidiary from location
                var subsidiaryId = '';
                try {
                    var locRec = record.load({type: 'location', id: locationId});
                    subsidiaryId = locRec.getValue('subsidiary');
                } catch(e) {
                    log.error('handleSaveCycleRecord - Location Load', e.message);
                }

                var today = new Date();
                var dateStr = (today.getMonth() + 1) + '/' + today.getDate() + '/' + today.getFullYear();

                // Create parent record
                var parentRec = record.create({type: 'customrecord_wms_cycle_count', isDynamic: true});
                parentRec.setValue({fieldId: 'custrecord_inventory_cycle_location', value: locationId});
                if (subsidiaryId) {
                    parentRec.setValue({fieldId: 'custrecord_inventory_cycle_subsidiary', value: subsidiaryId});
                }
                parentRec.setValue({fieldId: 'custrecord_inventory_cycle_status', value: '1'}); // 1 = In Progress
                parentRec.setValue({fieldId: 'custrecord_inventory_cycle_date', value: today});
                parentRec.setValue({fieldId: 'custrecord_inventory_cycle_memo', value: 'WMS Cycle Count - ' + dateStr});

                var parentId = parentRec.save();
                log.debug('handleSaveCycleRecord', 'Parent record created: ' + parentId);

                // Create child lines — detect isSerial/isLot server-side
                lines.forEach(function(line) {
                    try {
                        // Server-side detection: search inventory numbers to determine item type
                        var isSerial = line.isSerial || false;
                        var isLot = line.isLot || false;
                        var lineBinId = line.binId || '';
                        var binSetByClient = (line.binId !== undefined && line.binId !== null);
                        var invNumbers = [];

                        search.create({
                            type: 'inventorybalance',
                            filters: [
                                ['item', 'anyof', line.itemId], 'AND',
                                ['location', 'anyof', locationId], 'AND',
                                ['onhand', 'greaterthan', '0']
                            ],
                            columns: [
                                search.createColumn({name: 'inventorynumber', join: 'inventorynumber'}),
                                search.createColumn({name: 'internalid', join: 'inventorynumber'}),
                                'binnumber', 'onhand'
                            ]
                        }).run().each(function(r) {
                            var invNum = r.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                            var invId = r.getValue({name: 'internalid', join: 'inventorynumber'});
                            if (invNum && invId) {
                                invNumbers.push({name: invNum, id: invId, qty: parseFloat(r.getValue('onhand')) || 0});
                            }
                            // Get bin from search only if client did not explicitly set it
                            if (!binSetByClient && !lineBinId) {
                                var bn = r.getValue('binnumber');
                                if (bn) lineBinId = bn;
                            }
                            return invNumbers.length < 200;
                        });

                        // Override client detection with server-side if inventory numbers exist
                        if (!isSerial && !isLot && invNumbers.length > 0) {
                            var allQtyOne = true;
                            invNumbers.forEach(function(n) { if (n.qty !== 1) allQtyOne = false; });
                            if (allQtyOne && invNumbers.length > 1) { isSerial = true; }
                            else { isLot = true; }
                            log.debug('handleSaveCycleRecord - Fallback', 'item=' + line.itemId + ', isSerial=' + isSerial + ', isLot=' + isLot);
                        }

                        var childRec = record.create({type: 'customrecord_wms_cycle_count_line'});
                        childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_parent', value: parentId});
                        childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_item', value: line.itemId});
                        childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_sys_qty', value: line.systemQty || 0});
                        childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_phys_cnt', value: line.physicalCount || 0});
                        childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_variance', value: line.variance || 0});
                        childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_adj_qty', value: line.adjustQty || 0});
                        childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_is_ser', value: isSerial});
                        childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_is_lot', value: isLot});
                        if (line.checkedSerials && line.checkedSerials.length > 0) {
                            childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_ser_json', value: JSON.stringify(line.checkedSerials)});
                        }
                        if (line.newSerials && line.newSerials.length > 0) {
                            childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_new_ser', value: JSON.stringify(line.newSerials)});
                            log.debug('handleSaveCycleRecord - NewSerials', 'Item: ' + line.itemId + ', newSerials: ' + JSON.stringify(line.newSerials));
                        }
                        if (lineBinId) {
                            childRec.setValue({fieldId: 'custrecord_inv_cycle_ln_bin', value: lineBinId});
                        }
                        log.debug('handleSaveCycleRecord - Saving Line', 'Item: ' + line.itemId + ', sysQty: ' + (line.systemQty || 0) + ', physCnt: ' + (line.physicalCount || 0) + ', variance: ' + (line.variance || 0) + ', adjQty: ' + (line.adjustQty || 0) + ', isSer: ' + isSerial + ', isLot: ' + isLot + ', checkedSer: ' + (line.checkedSerials ? line.checkedSerials.length : 0) + ', newSer: ' + (line.newSerials ? line.newSerials.length : 0) + ', bin: ' + (lineBinId || 'none'));
                        childRec.save();
                    } catch(lineErr) {
                        log.error('handleSaveCycleRecord - Line Error', 'Item: ' + line.itemId + ' - ' + lineErr.message);
                    }
                });

                var recordUrl = url.resolveRecord({recordType: 'customrecord_wms_cycle_count', recordId: parentId, isEditMode: false});
                response.write(JSON.stringify({success: true, recordId: parentId, recordUrl: recordUrl}));
            } catch(e) {
                log.error('handleSaveCycleRecord Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        function handleApproveCycleRecord(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var body = JSON.parse(request.body);
                var recordId = body.recordId;
                if (!recordId) throw new Error('Missing record ID');

                record.submitFields({
                    type: 'customrecord_wms_cycle_count',
                    id: recordId,
                    values: {
                        'custrecord_inventory_cycle_status': '2' // Approved
                    }
                });

                log.debug('handleApproveCycleRecord', 'Record ' + recordId + ' approved');
                response.write(JSON.stringify({success: true, recordId: recordId}));
            } catch(e) {
                log.error('handleApproveCycleRecord Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        function handleRejectCycleRecord(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var body = JSON.parse(request.body);
                var recordId = body.recordId;
                if (!recordId) throw new Error('Missing record ID');

                record.submitFields({
                    type: 'customrecord_wms_cycle_count',
                    id: recordId,
                    values: {
                        'custrecord_inventory_cycle_status': '3' // Rejected
                    }
                });

                log.debug('handleRejectCycleRecord', 'Record ' + recordId + ' rejected');
                response.write(JSON.stringify({success: true, recordId: recordId}));
            } catch(e) {
                log.error('handleRejectCycleRecord Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        function handleDeleteCycleRecord(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var body = JSON.parse(request.body);
                var recordId = body.recordId;
                if (!recordId) throw new Error('Missing record ID');

                // Check if there's an associated inventory adjustment
                var adjId = '';
                try {
                    var ccRec = record.load({type: 'customrecord_wms_cycle_count', id: recordId});
                    adjId = ccRec.getValue('custrecord_inventory_cycle_adj_id') || '';
                } catch(loadErr) {
                    log.error('handleDeleteCycleRecord - Load CC', loadErr.message);
                }

                // Delete inventory adjustment if exists
                var adjDeleted = false;
                if (adjId) {
                    try {
                        record.delete({type: 'inventoryadjustment', id: adjId});
                        adjDeleted = true;
                        log.debug('handleDeleteCycleRecord', 'Deleted Inventory Adjustment #' + adjId);
                    } catch(adjErr) {
                        log.error('handleDeleteCycleRecord - Delete Adj', 'Adj #' + adjId + ': ' + adjErr.message);
                    }
                }

                // Delete child lines
                var childIds = [];
                search.create({
                    type: 'customrecord_wms_cycle_count_line',
                    filters: [
                        ['custrecord_inv_cycle_ln_parent', 'anyof', recordId]
                    ],
                    columns: ['internalid']
                }).run().each(function(r) {
                    childIds.push(r.id);
                    return true;
                });

                childIds.forEach(function(childId) {
                    record.delete({type: 'customrecord_wms_cycle_count_line', id: childId});
                });

                // Delete parent record
                record.delete({type: 'customrecord_wms_cycle_count', id: recordId});

                log.debug('handleDeleteCycleRecord', 'Deleted CC-' + recordId + ' with ' + childIds.length + ' lines' + (adjDeleted ? ' + Adj #' + adjId : ''));
                response.write(JSON.stringify({success: true, deleted: recordId, lines: childIds.length, adjDeleted: adjDeleted, adjId: adjId}));
            } catch(e) {
                log.error('handleDeleteCycleRecord Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        function handleUpdateCCLines(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var body = JSON.parse(request.body);
                var lines = body.lines || [];
                var parentRecordId = body.recordId || '';
                log.debug('handleUpdateCCLines - Input', 'lines=' + lines.length + ', data=' + JSON.stringify(lines).substring(0, 500));
                if (lines.length === 0) throw new Error('No lines to update');

                // Set parent status back to In Progress (1) if currently Rejected (3)
                if (parentRecordId) {
                    try {
                        var currentStatus = search.lookupFields({type: 'customrecord_wms_cycle_count', id: parentRecordId, columns: ['custrecord_inventory_cycle_status']});
                        var curVal = currentStatus.custrecord_inventory_cycle_status && currentStatus.custrecord_inventory_cycle_status.length > 0 ? currentStatus.custrecord_inventory_cycle_status[0].value : '';
                        if (curVal === '3') {
                            record.submitFields({type: 'customrecord_wms_cycle_count', id: parentRecordId, values: {'custrecord_inventory_cycle_status': '1'}});
                        }
                    } catch(statusErr) {
                        log.error('handleUpdateCCLines - Status Update', statusErr.message);
                    }
                }

                lines.forEach(function(line) {
                    log.debug('handleUpdateCCLines - Line', 'lineId=' + line.lineId + ', physCnt=' + line.physCnt + ', variance=' + line.variance + ', adjQty=' + line.adjQty + ', newSerials=' + (line.newSerials ? line.newSerials.length : 0));
                    var updateVals = {
                        'custrecord_inv_cycle_ln_phys_cnt': line.physCnt || 0,
                        'custrecord_inv_cycle_ln_variance': line.variance || 0,
                        'custrecord_inv_cycle_ln_adj_qty': line.adjQty || 0
                    };
                    // Save new serials if provided
                    if (line.newSerials && line.newSerials.length > 0) {
                        updateVals['custrecord_inv_cycle_ln_new_ser'] = JSON.stringify(line.newSerials);
                    } else if (line.newSerials && line.newSerials.length === 0) {
                        updateVals['custrecord_inv_cycle_ln_new_ser'] = '';
                    }
                    // Save bin — set value if provided, clear if explicitly empty
                    if (line.binId) {
                        updateVals['custrecord_inv_cycle_ln_bin'] = line.binId;
                    } else if (line.binId !== undefined) {
                        updateVals['custrecord_inv_cycle_ln_bin'] = '';
                    }
                    record.submitFields({
                        type: 'customrecord_wms_cycle_count_line',
                        id: line.lineId,
                        values: updateVals
                    });
                });

                log.debug('handleUpdateCCLines', lines.length + ' lines updated');
                response.write(JSON.stringify({success: true, updated: lines.length}));
            } catch(e) {
                log.error('handleUpdateCCLines Error', e);
                response.write(JSON.stringify({success: false, message: e.message}));
            }
        }

        function handleAdjustFromRecord(request, response) {
            response.setHeader({name: 'Content-Type', value: 'application/json'});
            try {
                var body = JSON.parse(request.body);
                var recordId = body.recordId;
                var locationId = body.locationId;
                var newSerialsMap = body.newSerialsMap || {};
                var binIdMap = body.binIdMap || {};
                log.debug('handleAdjustFromRecord - Input', 'recordId=' + recordId + ', locationId=' + locationId + ', newSerialsMap keys=' + Object.keys(newSerialsMap).join(',') + ', binIdMap keys=' + Object.keys(binIdMap).join(','));
                if (!recordId || !locationId) throw new Error('Missing record ID or location');

                // Search child lines for this cycle count
                var lines = [];
                search.create({
                    type: 'customrecord_wms_cycle_count_line',
                    filters: [
                        ['custrecord_inv_cycle_ln_parent', 'anyof', recordId]
                    ],
                    columns: [
                        'custrecord_inv_cycle_ln_item',
                        'custrecord_inv_cycle_ln_sys_qty',
                        'custrecord_inv_cycle_ln_phys_cnt',
                        'custrecord_inv_cycle_ln_variance',
                        'custrecord_inv_cycle_ln_adj_qty',
                        'custrecord_inv_cycle_ln_is_ser',
                        'custrecord_inv_cycle_ln_is_lot',
                        'custrecord_inv_cycle_ln_ser_json',
                        'custrecord_inv_cycle_ln_bin',
                        'custrecord_inv_cycle_ln_new_ser'
                    ]
                }).run().each(function(r) {
                    var adjQty = parseFloat(r.getValue('custrecord_inv_cycle_ln_adj_qty')) || 0;
                    var lineId = r.id;
                    if (adjQty !== 0) {
                        // newSerials: prefer client-passed map, fallback to DB-stored field
                        var lineNewSerials = newSerialsMap[lineId] || [];
                        if (lineNewSerials.length === 0) {
                            var newSerField = r.getValue('custrecord_inv_cycle_ln_new_ser') || '';
                            if (newSerField) {
                                try { lineNewSerials = JSON.parse(newSerField); } catch(nse) {}
                            }
                        }
                        // binId: prefer client-passed binIdMap, fallback to DB-stored field
                        var lineBinId = binIdMap[lineId] || r.getValue('custrecord_inv_cycle_ln_bin') || '';
                        lines.push({
                            itemId: r.getValue('custrecord_inv_cycle_ln_item'),
                            adjQty: adjQty,
                            isSerial: r.getValue('custrecord_inv_cycle_ln_is_ser'),
                            isLot: r.getValue('custrecord_inv_cycle_ln_is_lot'),
                            serJson: r.getValue('custrecord_inv_cycle_ln_ser_json') || '',
                            binId: lineBinId,
                            newSerials: lineNewSerials
                        });
                    }
                    return lines.length < 500;
                });

                if (lines.length === 0) {
                    response.write(JSON.stringify({success: false, message: 'No lines with non-zero adjust qty'}));
                    return;
                }

                var today = new Date();
                var dateStr = (today.getMonth() + 1) + '/' + today.getDate() + '/' + today.getFullYear();

                // Get subsidiary from location
                var subsidiaryId = '';
                try {
                    var locRec = record.load({type: record.Type.LOCATION, id: locationId});
                    subsidiaryId = locRec.getValue('subsidiary');
                } catch(locErr) {
                    log.error('handleAdjustFromRecord - Location Load', locErr.message);
                }

                // Get account and class from items — try each until found
                var itemAccount = '';
                var itemClass = '';
                for (var li = 0; li < lines.length; li++) {
                    try {
                        var itemLookup = search.lookupFields({
                            type: search.Type.ITEM,
                            id: lines[li].itemId,
                            columns: ['expenseaccount', 'class']
                        });
                        if (!itemAccount && itemLookup.expenseaccount && itemLookup.expenseaccount.length > 0) {
                            itemAccount = itemLookup.expenseaccount[0].value;
                        }
                        if (!itemClass && itemLookup['class'] && itemLookup['class'].length > 0) {
                            itemClass = itemLookup['class'][0].value;
                        }
                        if (itemAccount && itemClass) break;
                    } catch(itemLookupErr) {
                        log.debug('handleAdjustFromRecord - Item Lookup', itemLookupErr.message);
                    }
                }

                // Fallback: if no class from items, get from recent transaction or first classification
                if (!itemClass && lines.length > 0) {
                    try {
                        search.create({
                            type: 'transaction',
                            filters: [['item', 'anyof', lines[0].itemId], 'AND', ['class', 'noneof', '@NONE@']],
                            columns: [search.createColumn({name: 'class', sort: search.Sort.DESC})]
                        }).run().each(function(r) { itemClass = r.getValue('class'); return false; });
                    } catch(e) {}
                }
                if (!itemClass) {
                    try {
                        search.create({
                            type: 'classification',
                            columns: ['internalid'],
                            filters: subsidiaryId ? [['subsidiary', 'anyof', subsidiaryId]] : []
                        }).run().each(function(r) { itemClass = r.getValue('internalid'); return false; });
                    } catch(e) {}
                }

                var _d = []; // debug log collector
                var adjRec = record.create({type: 'inventoryadjustment', isDynamic: true});
                if (subsidiaryId) {
                    adjRec.setValue({fieldId: 'subsidiary', value: subsidiaryId});
                }
                adjRec.setValue({fieldId: 'adjlocation', value: locationId});
                if (itemAccount) {
                    adjRec.setValue({fieldId: 'account', value: itemAccount});
                }
                if (itemClass) {
                    adjRec.setValue({fieldId: 'class', value: itemClass});
                }
                adjRec.setValue({fieldId: 'memo', value: 'WMS Cycle Count CC-' + recordId + ' - ' + dateStr});
                _d.push('[0] Header: subsidiary=' + subsidiaryId + ', loc=' + locationId + ', account=' + itemAccount + ', class=' + itemClass);

                lines.forEach(function(line) {
                    var invNumbers = [];
                    var binRows = [];
                    var rawCount = 0;
                    var lineNewSerials = line.newSerials || [];
                    var isSerLot = (line.isSerial === true || line.isSerial === 'T' || line.isLot === true || line.isLot === 'T');
                    _d.push('[0a] Line: item=' + line.itemId + ', adjQty=' + line.adjQty + ', isSerial=' + line.isSerial + ', isLot=' + line.isLot + ', serJson=' + (line.serJson ? line.serJson.substring(0, 100) : '') + ', binId=' + line.binId + ', newSerials=' + lineNewSerials.length);

                    var balFilters = [
                        ['item', 'anyof', line.itemId], 'AND',
                        ['location', 'anyof', locationId], 'AND',
                        ['onhand', 'greaterthan', '0']
                    ];
                    search.create({
                        type: 'inventorybalance',
                        filters: balFilters,
                        columns: [
                            search.createColumn({name: 'inventorynumber', join: 'inventorynumber'}),
                            search.createColumn({name: 'internalid', join: 'inventorynumber'}),
                            'onhand',
                            'binnumber'
                        ]
                    }).run().each(function(r) {
                        rawCount++;
                        var invName = r.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                        var invId = r.getValue({name: 'internalid', join: 'inventorynumber'});
                        var rowBin = r.getValue('binnumber') || '';
                        var rowQty = parseFloat(r.getValue('onhand')) || 0;
                        if (invName && invId) {
                            invNumbers.push({name: invName, id: invId, qty: rowQty, binId: rowBin});
                        } else if (rowBin) {
                            binRows.push({binId: rowBin, qty: rowQty});
                        }
                        return true;
                    });

                    _d.push('[1] Search: item=' + line.itemId + ', rawRows=' + rawCount + ', invNumbers=' + invNumbers.length + ', binRows=' + binRows.length + ', adjQty=' + line.adjQty);

                    // Filter invNumbers to only UNCHECKED serials using serJson (checked list)
                    if (invNumbers.length > 0 && isSerLot) {
                        if (line.serJson) {
                            try {
                                var checkedList = JSON.parse(line.serJson);
                                var checkedMap = {};
                                checkedList.forEach(function(s) { checkedMap[String(s)] = true; });
                                var allCount = invNumbers.length;
                                invNumbers = invNumbers.filter(function(inv) { return !checkedMap[inv.name]; });
                                _d.push('[1f] Filtered invNumbers: all=' + allCount + ', checked=' + checkedList.length + ', unchecked(toIssue)=' + invNumbers.length);
                            } catch(fe) {
                                _d.push('[1f] Filter error: ' + fe.message);
                            }
                        } else {
                            // No serJson means all existing serials were checked (none to issue)
                            _d.push('[1f] No serJson — clearing invNumbers (all checked or none existed). Was: ' + invNumbers.length);
                            invNumbers = [];
                        }
                    }

                    // Fallback for serial/lot items: if inventorybalance returned no serial data,
                    // use serJson + inventorynumber search to find serial IDs
                    if (invNumbers.length === 0 && isSerLot && line.adjQty < 0 && line.serJson) {
                        _d.push('[1b] Fallback: parsing serJson for serial names');
                        try {
                            var checkedSerials = JSON.parse(line.serJson);
                            var allSerials = [];
                            var fbFilters = [
                                ['item', 'anyof', line.itemId], 'AND',
                                ['location', 'anyof', locationId], 'AND',
                                ['inventorynumber', 'noneof', '@NONE@']
                            ];
                            if (line.binId) {
                                fbFilters.push('AND');
                                fbFilters.push(['binnumber', 'anyof', line.binId]);
                            }
                            search.create({
                                type: 'inventorybalance',
                                filters: fbFilters,
                                columns: [
                                    search.createColumn({name: 'inventorynumber', join: 'inventorynumber'}),
                                    search.createColumn({name: 'internalid', join: 'inventorynumber'}),
                                    'onhand', 'binnumber'
                                ]
                            }).run().each(function(r) {
                                var sn = r.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                                var sid = r.getValue({name: 'internalid', join: 'inventorynumber'});
                                if (sn && sid) {
                                    allSerials.push({name: sn, id: sid, qty: parseFloat(r.getValue('onhand')) || 1, binId: r.getValue('binnumber') || ''});
                                }
                                return true;
                            });
                            _d.push('[1c] Fallback search: allSerials=' + allSerials.length);
                            if (allSerials.length > 0) {
                                var checkedSet = {};
                                checkedSerials.forEach(function(s) { checkedSet[String(s)] = true; });
                                allSerials.forEach(function(s) {
                                    if (!checkedSet[s.name]) invNumbers.push(s);
                                });
                                _d.push('[1d] Checked=' + checkedSerials.length + ', unchecked(toIssue)=' + invNumbers.length);
                            }
                        } catch(jsonErr) {
                            _d.push('[1e] serJson parse error: ' + jsonErr.message);
                        }
                    }

                    if (invNumbers.length > 0) {
                        _d.push('[1a] InvNumbers: ' + JSON.stringify(invNumbers));
                    }

                    adjRec.selectNewLine({sublistId: 'inventory'});
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: line.itemId});
                    adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'location', value: locationId});
                    if (itemClass && !adjRec.getCurrentSublistValue({sublistId: 'inventory', fieldId: 'class'})) {
                        adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'class', value: itemClass});
                    }

                    _d.push('[PATH-DECISION] invNumbers=' + invNumbers.length + ', lineNewSerials=' + lineNewSerials.length + ', binRows=' + binRows.length + ', binId=' + (line.binId || '') + ', isSerLot=' + isSerLot + ', adjQty=' + line.adjQty);
                    var pathName = (invNumbers.length > 0 && lineNewSerials.length > 0) ? 'MIXED' :
                        (invNumbers.length > 0) ? 'ISSUE_ONLY' :
                        (lineNewSerials.length > 0) ? 'RECEIPT_ONLY' :
                        (binRows.length > 0 || line.binId) ? 'BIN_MANAGED' : 'PLAIN';
                    _d.push('[PATH] → ' + pathName);
                    log.debug('handleAdjustFromRecord - PATH', 'item=' + line.itemId + ' | ' + pathName + ' | invNumbers=' + invNumbers.length + ', lineNewSerials=' + lineNewSerials.length + ', binRows=' + binRows.length + ', binId=' + (line.binId || '') + ', adjQty=' + line.adjQty);

                    if (invNumbers.length > 0 && lineNewSerials.length > 0) {
                        // MIXED: both issue (remove) and receipt (add) — need separate inventory lines
                        var issueQty = 0;
                        invNumbers.forEach(function(inv) { issueQty += (inv.qty || 1); });
                        var receiptQty = lineNewSerials.length;
                        var targetBin = line.binId || '';
                        _d.push('[2] MIXED path: issueQty=' + issueQty + ', receiptQty=' + receiptQty + ', adjQty=' + line.adjQty);

                        // Current line: Negative adjustment — issue unchecked serials
                        adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: -issueQty});
                        var invDetailIssue = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});
                        var ecI = invDetailIssue.getLineCount({sublistId: 'inventoryassignment'});
                        for (var riI = ecI - 1; riI >= 0; riI--) {
                            invDetailIssue.removeLine({sublistId: 'inventoryassignment', line: riI});
                        }
                        invNumbers.forEach(function(inv) {
                            if (!inv.id) return;
                            var qty = inv.qty || 1;
                            invDetailIssue.selectNewLine({sublistId: 'inventoryassignment'});
                            invDetailIssue.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', value: inv.id});
                            invDetailIssue.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: qty});
                            if (inv.binId) {
                                invDetailIssue.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: inv.binId});
                            }
                            invDetailIssue.commitLine({sublistId: 'inventoryassignment'});
                            _d.push('[6] Issued: id=' + inv.id + ', name=' + inv.name + ', qty=' + qty + ', bin=' + inv.binId);
                        });
                        adjRec.commitLine({sublistId: 'inventory'});
                        _d.push('[7a] Issue line committed');

                        // New line: Positive adjustment — receipt new serials
                        adjRec.selectNewLine({sublistId: 'inventory'});
                        adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: line.itemId});
                        adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'location', value: locationId});
                        if (itemClass) {
                            try { adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'class', value: itemClass}); } catch(ce) {}
                        }
                        adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: receiptQty});
                        var invDetailReceipt = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});
                        var ecR = invDetailReceipt.getLineCount({sublistId: 'inventoryassignment'});
                        _d.push('[4] Receipt auto-lines=' + ecR);
                        for (var niR = 0; niR < lineNewSerials.length; niR++) {
                            if (!lineNewSerials[niR].number) continue;
                            if (niR < ecR) {
                                invDetailReceipt.selectLine({sublistId: 'inventoryassignment', line: niR});
                            } else {
                                invDetailReceipt.selectNewLine({sublistId: 'inventoryassignment'});
                            }
                            invDetailReceipt.setCurrentSublistText({sublistId: 'inventoryassignment', fieldId: 'receiptinventorynumber', text: lineNewSerials[niR].number});
                            invDetailReceipt.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: 1});
                            if (targetBin) {
                                invDetailReceipt.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: targetBin});
                            }
                            invDetailReceipt.commitLine({sublistId: 'inventoryassignment'});
                            _d.push('[6] Receipt new serial: name=' + lineNewSerials[niR].number + ', bin=' + targetBin);
                        }
                        var finalEcR = invDetailReceipt.getLineCount({sublistId: 'inventoryassignment'});
                        for (var rxR = finalEcR - 1; rxR >= lineNewSerials.length; rxR--) {
                            invDetailReceipt.removeLine({sublistId: 'inventoryassignment', line: rxR});
                        }
                        adjRec.commitLine({sublistId: 'inventory'});
                        _d.push('[7] MIXED SUMMARY: issueQty=' + issueQty + ', receiptQty=' + receiptQty);

                    } else if (invNumbers.length > 0) {
                        // ISSUE ONLY: remove existing serials (negative adjustment)
                        var targetBin = line.binId || '';
                        adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: line.adjQty});
                        _d.push('[2] adjustqtyby=' + line.adjQty + ' (issue-only path, unchecked=' + invNumbers.length + ')');

                        var invDetail = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});
                        var ec = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                        _d.push('[4] Existing assignment lines=' + ec);
                        for (var ri = ec - 1; ri >= 0; ri--) {
                            invDetail.removeLine({sublistId: 'inventoryassignment', line: ri});
                        }
                        _d.push('[5] After removeLine=' + invDetail.getLineCount({sublistId: 'inventoryassignment'}));

                        var assignedCount = 0;
                        var assignedTotal = 0;
                        invNumbers.forEach(function(inv) {
                            if (!inv.id) return;
                            var qty = inv.qty || 1;
                            invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                            invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', value: inv.id});
                            invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: qty});
                            if (inv.binId) {
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: inv.binId});
                            }
                            invDetail.commitLine({sublistId: 'inventoryassignment'});
                            assignedCount++;
                            assignedTotal += qty;
                            _d.push('[6] Issued: id=' + inv.id + ', name=' + inv.name + ', qty=' + qty + ', bin=' + inv.binId);
                        });
                        _d.push('[7] ISSUE SUMMARY: lines=' + assignedCount + ', issuedTotal=' + assignedTotal + ', finalLines=' + invDetail.getLineCount({sublistId: 'inventoryassignment'}));

                    } else if (lineNewSerials.length > 0) {
                        // RECEIPT ONLY: add new serials (positive adjustment)
                        var targetBin = line.binId || '';
                        _d.push('[2-pre] RECEIPT_ONLY: about to set adjustqtyby=' + lineNewSerials.length + ', targetBin=' + targetBin);
                        try {
                            adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: lineNewSerials.length});
                            _d.push('[2] adjustqtyby=' + lineNewSerials.length + ' (receipt-only path, newSerials=' + lineNewSerials.length + ') — OK');
                        } catch(e2) {
                            _d.push('[2-ERROR] setAdjustQtyBy FAILED: ' + e2.message);
                            log.error('RECEIPT_ONLY setAdjustQtyBy', e2.message);
                            throw e2;
                        }

                        var invDetail = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});
                        var ec = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                        _d.push('[4] Auto-populated receipt lines=' + ec);

                        for (var niL = 0; niL < lineNewSerials.length; niL++) {
                            if (!lineNewSerials[niL].number) continue;
                            _d.push('[5] Processing newSerial[' + niL + ']=' + lineNewSerials[niL].number + ', ec=' + ec);
                            try {
                                if (niL < ec) {
                                    invDetail.selectLine({sublistId: 'inventoryassignment', line: niL});
                                    _d.push('[5a] selectLine(' + niL + ') — OK');
                                } else {
                                    invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                    _d.push('[5a] selectNewLine — OK');
                                }
                            } catch(e5a) {
                                _d.push('[5a-ERROR] select line FAILED: ' + e5a.message);
                                log.error('RECEIPT_ONLY selectLine', e5a.message);
                                throw e5a;
                            }
                            try {
                                invDetail.setCurrentSublistText({sublistId: 'inventoryassignment', fieldId: 'receiptinventorynumber', text: lineNewSerials[niL].number});
                                _d.push('[5b] receiptinventorynumber=' + lineNewSerials[niL].number + ' — OK');
                            } catch(e5b) {
                                _d.push('[5b-ERROR] receiptinventorynumber FAILED: ' + e5b.message);
                                log.error('RECEIPT_ONLY receiptinventorynumber', e5b.message);
                                throw e5b;
                            }
                            try {
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: 1});
                                _d.push('[5c] quantity=1 — OK');
                            } catch(e5c) {
                                _d.push('[5c-ERROR] quantity FAILED: ' + e5c.message);
                                log.error('RECEIPT_ONLY quantity', e5c.message);
                                throw e5c;
                            }
                            if (targetBin) {
                                try {
                                    invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: targetBin});
                                    _d.push('[5d] binnumber=' + targetBin + ' — OK');
                                } catch(e5d) {
                                    _d.push('[5d-ERROR] binnumber FAILED: ' + e5d.message);
                                    log.error('RECEIPT_ONLY binnumber', e5d.message);
                                    throw e5d;
                                }
                            }
                            try {
                                invDetail.commitLine({sublistId: 'inventoryassignment'});
                                _d.push('[6] Receipt new serial: name=' + lineNewSerials[niL].number + ', bin=' + targetBin + ' — COMMITTED OK');
                            } catch(e6) {
                                _d.push('[6-ERROR] commitLine FAILED: ' + e6.message);
                                log.error('RECEIPT_ONLY commitLine', e6.message);
                                throw e6;
                            }
                        }
                        var finalEc = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                        _d.push('[7-pre] finalEc=' + finalEc + ', expected=' + lineNewSerials.length + ', removing extras from ' + (finalEc-1) + ' down to ' + lineNewSerials.length);
                        for (var rxL = finalEc - 1; rxL >= lineNewSerials.length; rxL--) {
                            invDetail.removeLine({sublistId: 'inventoryassignment', line: rxL});
                        }
                        _d.push('[7] RECEIPT SUMMARY: newSerials=' + lineNewSerials.length + ', finalLines=' + invDetail.getLineCount({sublistId: 'inventoryassignment'}));

                    } else if (binRows.length > 0 || line.binId) {
                        // Bin-managed items (non-serial/lot) — manually configure inventorydetail with bin
                        // For negative adj: must use bin where inventory actually exists
                        // For positive adj: use the CC record's bin (line.binId)
                        var searchBin = binRows.length > 0 ? binRows[0].binId : '';
                        var targetBin = (line.adjQty < 0 && searchBin) ? searchBin : (line.binId || searchBin);
                        _d.push('[2] bin-managed path: targetBin=' + targetBin + ', lineBinId=' + line.binId + ', searchBin=' + searchBin + ', binRowsBins=' + JSON.stringify(binRows) + ', adjQty=' + line.adjQty);

                        adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: line.adjQty});
                        _d.push('[3] adjustqtyby set OK');

                        var invDetail2 = adjRec.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});
                        _d.push('[3a] Got inventorydetail subrecord OK');

                        var ec2 = invDetail2.getLineCount({sublistId: 'inventoryassignment'});
                        _d.push('[4] Existing assignment lines=' + ec2);

                        // Remove all existing auto-populated lines
                        for (var ri2 = ec2 - 1; ri2 >= 0; ri2--) {
                            invDetail2.removeLine({sublistId: 'inventoryassignment', line: ri2});
                        }

                        if (targetBin) {
                            invDetail2.selectNewLine({sublistId: 'inventoryassignment'});
                            invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: parseInt(targetBin)});
                            invDetail2.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: line.adjQty});
                            invDetail2.commitLine({sublistId: 'inventoryassignment'});
                            _d.push('[6] Added bin assignment: bin=' + targetBin + ', qty=' + line.adjQty);
                        }

                        _d.push('[7] finalLines=' + invDetail2.getLineCount({sublistId: 'inventoryassignment'}));

                    } else {
                        // Plain item — no inventorydetail needed
                        adjRec.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'adjustqtyby', value: line.adjQty});
                        _d.push('[2] No invNumbers, no bins — adjustqtyby=' + line.adjQty + ' (plain item path)');
                    }

                    // Mixed case already committed its own lines
                    var isLineMixed = (invNumbers.length > 0 && lineNewSerials.length > 0);
                    if (!isLineMixed) {
                        _d.push('[8] About to commitLine... Header class=' + adjRec.getValue({fieldId:'class'}) + ', Line class=' + adjRec.getCurrentSublistValue({sublistId:'inventory', fieldId:'class'}));
                        adjRec.commitLine({sublistId: 'inventory', ignoreMandatoryFields: true});
                        _d.push('[9] commitLine SUCCESS');
                    }
                });

                _d.push('[10] About to save... lineCount=' + adjRec.getLineCount({sublistId:'inventory'}) + ', Header class=' + adjRec.getValue({fieldId:'class'}));
                log.debug('handleAdjustFromRecord - PRE-SAVE', JSON.stringify(_d));
                var adjId = adjRec.save({ignoreMandatoryFields: true});
                _d.push('[11] SAVED adjId=' + adjId);

                try {
                    record.submitFields({
                        type: 'customrecord_wms_cycle_count',
                        id: recordId,
                        values: {
                            'custrecord_inventory_cycle_adj_id': adjId,
                            'custrecord_inventory_cycle_status': '4' // Adjusted
                        }
                    });
                } catch(adjSaveErr) {}

                var adjUrl = url.resolveRecord({recordType: 'inventoryadjustment', recordId: adjId, isEditMode: false});
                response.write(JSON.stringify({success: true, adjustmentId: adjId, adjustmentUrl: adjUrl, _debug: _d}));
            } catch(e) {
                log.error('handleAdjustFromRecord Error', e.message + ' | DEBUG: ' + JSON.stringify(_d));
                response.write(JSON.stringify({success: false, message: e.message, _debug: _d}));
            }
        }

        function lookupSerialId(serialNumber, itemId) {
            var serialId = null;
            try {
                search.create({
                    type: 'inventorynumber',
                    filters: [
                        ['inventorynumber', 'is', serialNumber],
                        'AND',
                        ['item', 'anyof', itemId]
                    ],
                    columns: ['internalid']
                }).run().each(function(r) {
                    serialId = r.id;
                    return false;
                });
            } catch(e) {
                log.error('lookupSerialId Error', e.message);
            }
            return serialId;
        }

        // ==================== ITEM DETAIL ====================
        function renderItemDetail(response, params) {
            var locationSession = getSession('inventory_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var itemId = params.item_id;
            if (!itemId) {
                response.write('<script>window.location.href="' + getSuiteletUrl('onhand') + '";</script>');
                return;
            }

            var html = getHeader('Item Detail', true);

            try {
                var itemName = '';
                var displayName = '';
                var isSerial = false;
                var isLot = false;
                search.create({
                    type: 'item',
                    filters: [['internalid', 'anyof', itemId]],
                    columns: ['itemid', 'displayname', 'isserialitem', 'islotitem']
                }).run().each(function(r) {
                    itemName = r.getValue('itemid');
                    displayName = r.getValue('displayname') || '';
                    var serVal = r.getValue('isserialitem');
                    var lotVal = r.getValue('islotitem');
                    isSerial = serVal === true || serVal === 'T' || String(serVal) === 'true';
                    isLot = lotVal === true || lotVal === 'T' || String(lotVal) === 'true';
                    if (!isSerial && !isLot) {
                        var serText = r.getText('isserialitem') || '';
                        var lotText = r.getText('islotitem') || '';
                        if (serText.toLowerCase() === 'yes') isSerial = true;
                        if (lotText.toLowerCase() === 'yes') isLot = true;
                    }
                    return false;
                });

                // Location Header
                html += '<div class="locked-location-bar">';
                html += '<div class="location-info">';
                html += '<span class="location-icon">📍</span>';
                html += '<span class="location-text">' + locationSession.name + '</span>';
                html += '</div>';
                html += '<a href="' + getSuiteletUrl('onhand') + '" class="change-location-btn">Back</a>';
                html += '</div>';

                // Item Info
                html += '<div class="detail-card">';
                html += '<div class="detail-header">';
                html += '<div class="detail-title">' + itemName + '</div>';
                if (displayName) {
                    html += '<div class="detail-subtitle">' + displayName + '</div>';
                }
                html += '<div class="detail-tags">';
                if (isSerial) html += '<span class="tag serial">Serialized</span>';
                if (isLot) html += '<span class="tag lot">Lot Tracked</span>';
                html += '</div>';
                html += '</div>';
                html += '</div>';

                // Bin breakdown
                html += '<div class="section-title">Bin Locations</div>';
                html += '<div class="bin-breakdown">';

                var binSearch = search.create({
                    type: 'inventorybalance',
                    filters: [
                        ['item', 'anyof', itemId],
                        'AND',
                        ['location', 'anyof', locationSession.id],
                        'AND',
                        ['onhand', 'greaterthan', '0']
                    ],
                    columns: [
                        'binnumber',
                        'onhand',
                        'available',
                        'status'
                    ]
                });

                var binResults = binSearch.run().getRange({start: 0, end: 100});

                if (binResults.length === 0) {
                    html += '<div class="empty-state small">';
                    html += '<div class="empty-text">No bin inventory found</div>';
                    html += '</div>';
                } else {
                    binResults.forEach(function(r) {
                        var binName = r.getText('binnumber') || 'Unassigned';
                        var onHand = r.getValue('onhand');
                        var status = r.getText('status') || 'Available';

                        html += '<div class="bin-row">';
                        html += '<div class="bin-info">';
                        html += '<div class="bin-name">' + binName + '</div>';
                        html += '<div class="bin-status">' + status + '</div>';
                        html += '</div>';
                        html += '<div class="bin-qty">' + onHand + '</div>';
                        html += '</div>';
                    });
                }

                html += '</div>';

                // Inventory numbers if applicable (serial or lot)
                if (isSerial || isLot) {
                    html += '<div class="section-title">' + (isSerial ? 'Serial Numbers' : 'Lot Numbers') + '</div>';
                    html += '<div class="serial-breakdown">';

                    var invNumSearch = search.create({
                        type: 'inventorybalance',
                        filters: [
                            ['item', 'anyof', itemId],
                            'AND',
                            ['location', 'anyof', locationSession.id],
                            'AND',
                            ['onhand', 'greaterthan', '0']
                        ],
                        columns: [
                            search.createColumn({name: 'inventorynumber', join: 'inventorynumber', sort: search.Sort.ASC}),
                            'binnumber',
                            'onhand'
                        ]
                    });

                    var invNumResults = invNumSearch.run().getRange({start: 0, end: 200});
                    var filteredResults = [];
                    invNumResults.forEach(function(r) {
                        var num = r.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                        if (num) filteredResults.push(r);
                    });

                    if (filteredResults.length === 0) {
                        html += '<div class="empty-state small">';
                        html += '<div class="empty-text">No ' + (isSerial ? 'serial' : 'lot') + ' numbers found</div>';
                        html += '</div>';
                    } else {
                        filteredResults.forEach(function(r) {
                            var invNum = r.getValue({name: 'inventorynumber', join: 'inventorynumber'});
                            var binName = r.getText('binnumber') || '-';
                            var qty = parseFloat(r.getValue('onhand')) || 0;

                            html += '<div class="serial-row">';
                            html += '<div class="serial-num">' + invNum + '</div>';
                            if (isLot) html += '<div class="serial-bin">Qty: ' + qty + '</div>';
                            html += '<div class="serial-bin">' + binName + '</div>';
                            html += '</div>';
                        });
                    }

                    html += '</div>';
                }

            } catch(e) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">⚠️</div>';
                html += '<div class="empty-text">Error loading item: ' + e.message + '</div>';
                html += '</div>';
            }

            html += getFooter();
            response.write(html);
        }

        // ==================== BIN DETAIL ====================
        function renderBinDetail(response, params) {
            var locationSession = getSession('inventory_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var binId = params.bin_id;
            if (!binId) {
                response.write('<script>window.location.href="' + getSuiteletUrl('bin') + '";</script>');
                return;
            }

            var html = getHeader('Bin Detail', true);

            try {
                // Get bin name - try loading record, fallback to search
                var binName = binId;
                try {
                    var binRecord = record.load({type: 'bin', id: binId});
                    binName = binRecord.getValue('binnumber');
                } catch(loadErr) {
                    // If can't load by ID, binId might be the bin name itself
                    log.debug('Bin Load', 'Could not load bin by ID: ' + binId + ', using as name');
                }

                // Location Header
                html += '<div class="locked-location-bar">';
                html += '<div class="location-info">';
                html += '<span class="location-icon">📍</span>';
                html += '<span class="location-text">' + locationSession.name + '</span>';
                html += '</div>';
                html += '<a href="' + getSuiteletUrl('bin') + '" class="change-location-btn">Back</a>';
                html += '</div>';

                // Bin Info
                html += '<div class="detail-card">';
                html += '<div class="detail-header">';
                html += '<div class="detail-icon">📁</div>';
                html += '<div class="detail-title">' + binName + '</div>';
                html += '</div>';
                html += '</div>';

                // Items in bin - search using inventorybalance grouped by item
                html += '<div class="section-title">Items in Bin</div>';
                html += '<div class="item-breakdown">';

                var itemSearch = search.create({
                    type: 'inventorybalance',
                    filters: [
                        ['binnumber', 'anyof', binId],
                        'AND',
                        ['location', 'anyof', locationSession.id],
                        'AND',
                        ['onhand', 'greaterthan', '0']
                    ],
                    columns: [
                        search.createColumn({name: 'item', summary: search.Summary.GROUP}),
                        search.createColumn({name: 'onhand', summary: search.Summary.SUM}),
                        search.createColumn({name: 'available', summary: search.Summary.SUM})
                    ]
                });

                var itemResults = [];
                itemSearch.run().each(function(r) {
                    itemResults.push({
                        name: r.getText({name: 'item', summary: search.Summary.GROUP}),
                        onHand: parseInt(r.getValue({name: 'onhand', summary: search.Summary.SUM})) || 0,
                        available: parseInt(r.getValue({name: 'available', summary: search.Summary.SUM})) || 0
                    });
                    return true;
                });

                log.debug('Bin Detail', 'Bin: ' + binId + ', Items found: ' + itemResults.length);

                if (itemResults.length === 0) {
                    html += '<div class="empty-state small">';
                    html += '<div class="empty-text">No items in this bin</div>';
                    html += '</div>';
                } else {
                    itemResults.forEach(function(item) {
                        html += '<div class="item-row">';
                        html += '<div class="item-info">';
                        html += '<div class="item-name">' + item.name + '</div>';
                        html += '<div class="item-status">Available: ' + item.available + '</div>';
                        html += '</div>';
                        html += '<div class="item-qty">' + item.onHand + '</div>';
                        html += '</div>';
                    });
                }

                html += '</div>';

            } catch(e) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">⚠️</div>';
                html += '<div class="empty-text">Error loading bin: ' + e.message + '</div>';
                html += '</div>';
            }

            html += getFooter();
            response.write(html);
        }

        // ==================== QUANTITY DETAIL ====================
        function renderQtyDetail(response, params) {
            var locationSession = getSession('inventory_location');
            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var page = parseInt(params.page) || 1;
            var ITEMS_PER_PAGE = 25;

            var html = getHeader('Quantity Breakdown', true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('dashboard') + '" class="change-location-btn">Dashboard</a>';
            html += '</div>';

            // Summary Card
            var stats = getInventoryStats(locationSession.id);
            html += '<div class="summary-card">';
            html += '<div class="summary-total">';
            html += '<div class="summary-num">' + stats.totalQty + '</div>';
            html += '<div class="summary-label">Total Quantity On Hand</div>';
            html += '</div>';
            html += '</div>';

            // Quantity by Item
            html += '<div class="section-title">Quantity by Item</div>';
            html += '<div class="qty-list">';

            try {
                var itemSearch = search.create({
                    type: 'item',
                    filters: [
                        ['inventorylocation', 'anyof', locationSession.id],
                        'AND',
                        ['locationquantityonhand', 'greaterthan', '0']
                    ],
                    columns: [
                        search.createColumn({name: 'itemid', sort: search.Sort.ASC}),
                        'displayname',
                        'locationquantityonhand',
                        'locationquantityavailable',
                        'isserialitem',
                        'islotitem'
                    ]
                });

                // Get all results for pagination count
                var allResults = [];
                itemSearch.run().each(function(r) {
                    allResults.push(r);
                    return allResults.length < 1000;
                });

                var totalResults = allResults.length;
                var totalPages = Math.ceil(totalResults / ITEMS_PER_PAGE);
                var startIndex = (page - 1) * ITEMS_PER_PAGE;
                var results = allResults.slice(startIndex, startIndex + ITEMS_PER_PAGE);

                log.debug('renderQtyDetail', 'Found ' + totalResults + ' items with inventory, showing page ' + page);

                if (results.length === 0) {
                    html += '<div class="empty-state">';
                    html += '<div class="empty-icon">📦</div>';
                    html += '<div class="empty-text">No inventory found</div>';
                    html += '</div>';
                } else {
                    results.forEach(function(r, idx) {
                        var itemName = r.getValue('itemid');
                        var displayName = r.getValue('displayname') || '';
                        var onHand = parseFloat(r.getValue('locationquantityonhand')) || 0;

                        // Try getting available from the result
                        var availableRaw = r.getValue('locationquantityavailable');
                        var available = parseFloat(availableRaw) || 0;

                        // Debug first 3 items
                        if (idx < 3) {
                            log.debug('renderQtyDetail Item ' + idx, 'Item: ' + itemName + ', OnHand: ' + onHand + ', AvailableRaw: ' + availableRaw + ', AvailableParsed: ' + available);
                        }

                        // If available is 0 but onHand > 0, default available to onHand (no committed/backorder)
                        if (available === 0 && onHand > 0) {
                            // Check if locationquantityavailable returned empty vs actual 0
                            if (availableRaw === '' || availableRaw === null || availableRaw === undefined) {
                                available = onHand; // Default to onHand if field is empty
                            }
                        }

                        var serVal2 = r.getValue('isserialitem');
                        var lotVal2 = r.getValue('islotitem');
                        var isSerial = serVal2 === true || serVal2 === 'T' || String(serVal2) === 'true';
                        var isLot = lotVal2 === true || lotVal2 === 'T' || String(lotVal2) === 'true';
                        if (!isSerial && !isLot) {
                            var serText2 = r.getText('isserialitem') || '';
                            var lotText2 = r.getText('islotitem') || '';
                            if (serText2.toLowerCase() === 'yes') isSerial = true;
                            if (lotText2.toLowerCase() === 'yes') isLot = true;
                        }

                        html += '<a href="' + getSuiteletUrl('item_detail', {item_id: r.id}) + '" class="qty-card">';
                        html += '<div class="qty-item-info">';
                        html += '<div class="qty-item-name">' + itemName + '</div>';
                        if (displayName) {
                            html += '<div class="qty-item-desc">' + displayName + '</div>';
                        }
                        html += '<div class="qty-item-tags">';
                        if (isSerial) html += '<span class="tag serial">Serial</span>';
                        if (isLot) html += '<span class="tag lot">Lot</span>';
                        html += '</div>';
                        html += '</div>';
                        html += '<div class="qty-numbers">';
                        html += '<div class="qty-onhand">';
                        html += '<div class="qty-value">' + onHand + '</div>';
                        html += '<div class="qty-label">On Hand</div>';
                        html += '</div>';
                        html += '<div class="qty-available">';
                        html += '<div class="qty-value available">' + available + '</div>';
                        html += '<div class="qty-label">Available</div>';
                        html += '</div>';
                        html += '</div>';
                        html += '</a>';
                    });
                }
                // Pagination
                if (totalPages > 1) {
                    html += '<div class="pagination">';
                    if (page > 1) {
                        html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=qty_detail&page=' + (page - 1) + '" class="page-btn">← Prev</a>';
                    }
                    html += '<span class="page-info">Page ' + page + ' of ' + totalPages + ' (' + totalResults + ' items)</span>';
                    if (page < totalPages) {
                        html += '<a href="/app/site/hosting/scriptlet.nl?script=customscript_wms_inventory_sl&deploy=customdeploy_wms_inventory_sl&action=qty_detail&page=' + (page + 1) + '" class="page-btn">Next →</a>';
                    }
                    html += '</div>';
                }

            } catch(e) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">⚠️</div>';
                html += '<div class="empty-text">Error loading quantities: ' + e.message + '</div>';
                html += '</div>';
            }

            html += '</div>';

            html += getFooter();
            response.write(html);
        }

        // ==================== HELPER FUNCTIONS ====================
        function getSuiteletUrl(action, params) {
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

        function getWMSHomeUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_suitelet',
                deploymentId: 'customdeploy_wms_suitelet'
            });
        }

        function getWMSSuiteletUrl(action, params) {
            var scriptUrl = url.resolveScript({
                scriptId: 'customscript_wms_suitelet',
                deploymentId: 'customdeploy_wms_suitelet'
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
                    columns: [
                        search.createColumn({name: 'name', sort: search.Sort.ASC}),
                        'internalid'
                    ]
                }).run().each(function(r) {
                    locations.push({
                        id: r.id,
                        name: r.getValue('name')
                    });
                    return true;
                });
            } catch(e) {
                log.error('Error getting locations', e);
            }
            return locations;
        }

        function getInventoryStats(locationId) {
            var stats = {totalItems: 0, totalQty: 0, totalSerials: 0, totalBins: 0};

            log.debug('getInventoryStats', 'Starting stats calculation for location: ' + locationId);

            try {
                // Total items with inventory at this location
                search.create({
                    type: 'item',
                    filters: [
                        ['inventorylocation', 'anyof', locationId],
                        'AND',
                        ['locationquantityonhand', 'greaterthan', '0']
                    ],
                    columns: [search.createColumn({name: 'internalid', summary: search.Summary.COUNT})]
                }).run().each(function(r) {
                    stats.totalItems = parseInt(r.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });
                log.debug('getInventoryStats', 'Total Items: ' + stats.totalItems);
            } catch(e) {
                log.error('getInventoryStats - Total Items Error', e.message);
            }

            try {
                // Total quantity - using item search with location quantity
                search.create({
                    type: 'item',
                    filters: [
                        ['inventorylocation', 'anyof', locationId],
                        'AND',
                        ['locationquantityonhand', 'greaterthan', '0']
                    ],
                    columns: [search.createColumn({name: 'locationquantityonhand', summary: search.Summary.SUM})]
                }).run().each(function(r) {
                    stats.totalQty = parseInt(r.getValue({name: 'locationquantityonhand', summary: search.Summary.SUM})) || 0;
                    return false;
                });
                log.debug('getInventoryStats', 'Total Qty: ' + stats.totalQty);
            } catch(e) {
                log.error('getInventoryStats - Total Qty Error', e.message);
            }

            try {
                // Serial/Lot numbers with quantity on hand at this location
                search.create({
                    type: 'inventorynumber',
                    filters: [
                        ['location', 'anyof', locationId],
                        'AND',
                        ['quantityonhand', 'greaterthan', '0']
                    ],
                    columns: [search.createColumn({name: 'internalid', summary: search.Summary.COUNT})]
                }).run().each(function(r) {
                    stats.totalSerials = parseInt(r.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });
                log.debug('getInventoryStats', 'Total Serials/Lots: ' + stats.totalSerials);
            } catch(e) {
                log.error('getInventoryStats - Serials Error', e.message);
            }

            try {
                // Active bins at this location (all bins, not just with inventory)
                search.create({
                    type: 'bin',
                    filters: [
                        ['location', 'anyof', locationId],
                        'AND',
                        ['inactive', 'is', 'F']
                    ],
                    columns: [search.createColumn({name: 'internalid', summary: search.Summary.COUNT})]
                }).run().each(function(r) {
                    stats.totalBins = parseInt(r.getValue({name: 'internalid', summary: search.Summary.COUNT})) || 0;
                    return false;
                });
                log.debug('getInventoryStats', 'Total Active Bins: ' + stats.totalBins);
            } catch(e) {
                log.error('getInventoryStats - Bins Error', e.message);
            }

            log.debug('getInventoryStats', 'Final Stats: ' + JSON.stringify(stats));
            return stats;
        }

        // Helper function to search serial numbers by text and return their IDs
        function getSerialIdsBySearch(searchText, locationId) {
            var serialIds = [];
            try {
                search.create({
                    type: 'inventorynumber',
                    filters: [
                        ['inventorynumber', 'contains', searchText],
                        'AND',
                        ['location', 'anyof', locationId],
                        'AND',
                        ['quantityonhand', 'greaterthan', '0']
                    ],
                    columns: ['internalid']
                }).run().each(function(r) {
                    serialIds.push(r.id);
                    return serialIds.length < 100; // Limit to 100 results
                });
            } catch(e) {
                log.error('getSerialIdsBySearch Error', e.message);
            }
            // Return at least one invalid ID if none found to prevent "anyof" error
            return serialIds.length > 0 ? serialIds : ['@NONE@'];
        }

        function getBinInventoryCount(binId, locationId) {
            var result = {items: 0, qty: 0};
            try {
                search.create({
                    type: 'inventorybalance',
                    filters: [
                        ['binnumber', 'anyof', binId],
                        'AND',
                        ['location', 'anyof', locationId],
                        'AND',
                        ['onhand', 'greaterthan', '0']
                    ],
                    columns: [
                        search.createColumn({name: 'item', summary: search.Summary.COUNT}),
                        search.createColumn({name: 'onhand', summary: search.Summary.SUM})
                    ]
                }).run().each(function(r) {
                    result.items = parseInt(r.getValue({name: 'item', summary: search.Summary.COUNT})) || 0;
                    result.qty = parseInt(r.getValue({name: 'onhand', summary: search.Summary.SUM})) || 0;
                    return false;
                });
            } catch(e) {}
            return result;
        }

        function setSession(key, value) {
            try {
                var wmsCache = cache.getCache({name: CACHE_NAME, scope: cache.Scope.PRIVATE});
                wmsCache.put({key: key, value: JSON.stringify(value), ttl: CACHE_TTL});
            } catch(e) {
                log.error('Session set error', e);
            }
        }

        function getSession(key) {
            try {
                var wmsCache = cache.getCache({name: CACHE_NAME, scope: cache.Scope.PRIVATE});
                var value = wmsCache.get({key: key});
                return value ? JSON.parse(value) : null;
            } catch(e) {
                return null;
            }
        }

        function escapeHtml(str) {
            if (!str) return '';
            return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }

        function getHeader(title, showBack) {
            var currentUser = runtime.getCurrentUser();
            var html = '<!DOCTYPE html><html><head>';
            html += '<meta charset="UTF-8">';
            html += '<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">';
            html += '<title>WMS Inventory - ' + title + '</title>';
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
            html += '<a href="' + getWMSSuiteletUrl('dashboard') + '" class="nav-menu-item"><span class="nav-item-icon">🏠</span><span class="nav-item-text">Home</span></a>';
            html += '<a href="' + getWMSSuiteletUrl('receiving') + '" class="nav-menu-item"><span class="nav-item-icon">📦</span><span class="nav-item-text">Receive</span></a>';
            html += '<a href="' + getWMSSuiteletUrl('quality') + '" class="nav-menu-item"><span class="nav-item-icon">✅</span><span class="nav-item-text">Quality</span></a>';
            html += '<a href="' + getSuiteletUrl('location') + '" class="nav-menu-item active"><span class="nav-item-icon">📊</span><span class="nav-item-text">Inventory</span></a>';
            html += '<a href="' + getWMSSuiteletUrl('shipping') + '" class="nav-menu-item"><span class="nav-item-icon">🚚</span><span class="nav-item-text">Shipping</span></a>';
            html += '<a href="' + getWMSSuiteletUrl('returns') + '" class="nav-menu-item disabled"><span class="nav-item-icon">↩️</span><span class="nav-item-text">Returns</span><span class="nav-item-badge">Soon</span></a>';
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
            var html = '</main>';
            html += '<footer class="bottom-footer">';
            html += '<span>WMS Inventory v1.0</span>';
            html += '</footer>';
            html += '</body></html>';
            return html;
        }

        function getInitials(name) {
            if (!name) return '?';
            var parts = name.split(' ');
            if (parts.length >= 2) {
                return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
            }
            return name.substring(0, 2).toUpperCase();
        }

        function getStyles() {
            return '<style>' +
            // Base Styles
            '*{margin:0;padding:0;box-sizing:border-box}' +
            'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f5f7fa;min-height:100vh;padding-bottom:60px}' +
            '.top-nav{position:fixed;top:0;left:0;right:0;height:56px;background:#1a365d;display:flex;align-items:center;padding:0 16px;z-index:1000}' +
            '.nav-back{color:#fff;font-size:24px;text-decoration:none;width:40px}' +
            '.nav-spacer{width:40px}' +
            '.nav-title{flex:1;color:#fff;font-size:18px;font-weight:600;text-align:center}' +
            '.nav-user{width:36px;height:36px;background:rgba(255,255,255,.2);border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:14px;font-weight:600}' +
            '.hamburger{width:40px;height:40px;background:none;border:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;cursor:pointer;padding:8px}' +
            '.hamburger span{display:block;width:22px;height:2px;background:#fff;border-radius:1px}' +
            '.main-content{padding:70px 16px 20px;max-width:600px;margin:0 auto}' +

            // Slide-out Navigation
            '.nav-overlay{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.5);z-index:1500;opacity:0;visibility:hidden;transition:all .3s}' +
            '.nav-overlay.open{opacity:1;visibility:visible}' +
            '.nav-menu{position:fixed;top:0;right:-280px;width:280px;height:100%;background:#fff;z-index:2000;display:flex;flex-direction:column;transition:right .3s ease;box-shadow:-4px 0 20px rgba(0,0,0,.15)}' +
            '.nav-menu.open{right:0}' +
            '.nav-menu-header{background:linear-gradient(135deg,#1a365d,#2c5282);padding:24px 16px;display:flex;align-items:center;gap:12px}' +
            '.menu-user-avatar{width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:600;color:#fff}' +
            '.menu-user-info{flex:1}' +
            '.menu-user-name{color:#fff;font-weight:600;font-size:15px}' +
            '.menu-user-role{color:rgba(255,255,255,.7);font-size:12px;margin-top:2px}' +
            '.nav-close{background:none;border:none;color:#fff;font-size:20px;cursor:pointer;padding:8px}' +
            '.nav-menu-items{flex:1;padding:12px 0}' +
            '.nav-menu-item{display:flex;align-items:center;padding:14px 20px;text-decoration:none;color:#374151;font-size:15px;transition:background .2s}' +
            '.nav-menu-item:hover,.nav-menu-item:active{background:#f3f4f6}' +
            '.nav-menu-item.active{background:#eff6ff;color:#2563eb}' +
            '.nav-menu-item.disabled{opacity:.5;pointer-events:none}' +
            '.nav-item-icon{font-size:20px;width:32px}' +
            '.nav-item-text{flex:1}' +
            '.nav-item-badge{background:#fef3c7;color:#92400e;font-size:11px;padding:2px 8px;border-radius:10px}' +
            '.nav-menu-footer{padding:16px 20px;border-top:1px solid #e5e7eb}' +
            '.nav-footer-text{font-size:12px;color:#9ca3af}' +

            // Location Page
            '.location-page{text-align:center}' +
            '.page-title{margin-bottom:24px}' +
            '.page-title h1{font-size:24px;color:#1a365d;margin-bottom:8px}' +
            '.page-title p{color:#6b7280;font-size:14px}' +
            '.location-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}' +
            '.location-card{background:#fff;border-radius:12px;padding:20px;text-decoration:none;box-shadow:0 2px 8px rgba(0,0,0,.06);text-align:center;transition:transform .2s}' +
            '.location-card:active{transform:scale(.98)}' +
            '.location-icon{font-size:32px;margin-bottom:8px}' +
            '.location-name{font-size:14px;font-weight:600;color:#1a365d}' +

            // Locked Location Bar
            '.locked-location-bar{background:#fff;border-radius:12px;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.location-info{display:flex;align-items:center;gap:8px}' +
            '.location-icon{font-size:18px}' +
            '.location-text{font-weight:600;color:#1a365d}' +
            '.change-location-btn{color:#2563eb;text-decoration:none;font-size:14px;font-weight:500}' +

            // Stats Section
            '.stats-section{margin-bottom:20px}' +
            '.stats-row{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}' +
            '.stat-card{background:#fff;border-radius:12px;padding:16px 8px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.06);text-decoration:none;display:block}' +
            '.stat-card.clickable{cursor:pointer;transition:transform .2s,box-shadow .2s}' +
            '.stat-card.clickable:active{transform:scale(.95)}' +
            '.stat-card.clickable:hover{box-shadow:0 4px 12px rgba(0,0,0,.12)}' +
            '.stat-num{font-size:24px;font-weight:700;color:#2563eb}' +
            '.stat-label{font-size:11px;color:#6b7280;margin-top:4px}' +

            // Modules Section
            '.modules-section{margin-bottom:20px}' +
            '.modules-section h2{font-size:16px;color:#1a365d;margin-bottom:12px}' +
            '.modules-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}' +
            '.module-card{background:#fff;border-radius:16px;padding:24px 16px;text-align:center;text-decoration:none;color:#1a365d;box-shadow:0 2px 8px rgba(0,0,0,.06);transition:transform .2s,box-shadow .2s;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-height:160px}' +
            '.module-card:active{transform:scale(.98)}' +
            '.module-card.disabled{opacity:.6;pointer-events:none}' +
            '.module-icon{font-size:40px;margin-bottom:12px;flex-shrink:0}' +
            '.module-name{font-size:16px;font-weight:600;margin-bottom:4px;flex-shrink:0}' +
            '.module-desc{font-size:12px;color:#6b7280;margin-bottom:12px;flex-grow:1}' +
            '.module-status{font-size:11px;padding:4px 12px;border-radius:12px;display:inline-block;flex-shrink:0;margin-top:auto}' +
            '.module-status.available{background:#d1fae5;color:#059669}' +
            '.module-status.coming-soon{background:#fef3c7;color:#d97706}' +

            // Search Bar
            '.search-bar{margin-bottom:16px}' +
            '.search-form{display:flex;flex-direction:column;gap:10px}' +
            '.search-input-group{display:flex;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.search-icon{padding:14px 12px;color:#9ca3af}' +
            '.search-input{flex:1;border:none;outline:none;font-size:16px;padding:14px 0}' +
            '.search-btn{background:#2563eb;color:#fff;border:none;padding:14px 20px;font-weight:600;cursor:pointer}' +

            // Results Header
            '.results-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}' +
            '.results-count{font-size:14px;color:#6b7280}' +
            '.clear-search{color:#2563eb;text-decoration:none;font-size:14px}' +

            // Item List
            '.item-list{display:flex;flex-direction:column;gap:8px}' +
            '.item-card{background:#fff;border-radius:12px;padding:16px;text-decoration:none;display:flex;justify-content:space-between;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.item-card:active{background:#f9fafb}' +
            '.item-main{flex:1}' +
            '.item-name{font-size:15px;font-weight:600;color:#1a365d}' +
            '.item-desc{font-size:13px;color:#6b7280;margin-top:2px}' +
            '.item-tags{margin-top:6px;display:flex;gap:6px}' +
            '.tag{font-size:11px;padding:2px 8px;border-radius:10px;font-weight:500}' +
            '.tag.serial{background:#dbeafe;color:#1d4ed8}' +
            '.tag.lot{background:#fef3c7;color:#92400e}' +
            '.item-stats{display:flex;gap:16px;align-items:center}' +
            '.item-qty{text-align:right}' +
            '.qty-num{font-size:20px;font-weight:700;color:#059669}' +
            '.qty-label{font-size:11px;color:#6b7280}' +
            '.filter-row{display:flex}' +
            '.filter-select{flex:1;padding:10px 12px;border:1px solid #e5e7eb;border-radius:8px;font-size:14px;color:#374151;background:#fff;appearance:auto;cursor:pointer}' +
            '.filter-select:focus{outline:none;border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.1)}' +

            // Serial List
            '.serial-list{display:flex;flex-direction:column;gap:8px}' +
            '.serial-card{background:#fff;border-radius:12px;padding:16px;display:flex;justify-content:space-between;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.serial-main{flex:1}' +
            '.serial-num{font-size:15px;font-weight:600;color:#1a365d;font-family:monospace}' +
            '.serial-item{font-size:13px;color:#374151;margin-top:2px}' +
            '.serial-bin{font-size:12px;color:#6b7280;margin-top:2px}' +
            '.serial-status{font-size:12px;padding:4px 10px;border-radius:10px;font-weight:500}' +
            '.serial-status.available{background:#d1fae5;color:#059669}' +
            '.serial-status.other{background:#e5e7eb;color:#374151}' +

            // Bin List
            '.bin-list{display:flex;flex-direction:column;gap:8px}' +
            '.bin-card{background:#fff;border-radius:12px;padding:16px;text-decoration:none;display:flex;justify-content:space-between;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.bin-card:active{background:#f9fafb}' +
            '.bin-main{flex:1}' +
            '.bin-name{font-size:15px;font-weight:600;color:#1a365d}' +
            '.bin-qty{text-align:right}' +

            // Detail Pages
            '.detail-card{background:#fff;border-radius:12px;padding:20px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.detail-header{text-align:center}' +
            '.detail-icon{font-size:40px;margin-bottom:8px}' +
            '.detail-title{font-size:20px;font-weight:700;color:#1a365d}' +
            '.detail-subtitle{font-size:14px;color:#6b7280;margin-top:4px}' +
            '.detail-tags{margin-top:12px;display:flex;justify-content:center;gap:8px}' +
            '.section-title{font-size:14px;font-weight:600;color:#1a365d;margin-bottom:12px}' +
            '.bin-breakdown,.serial-breakdown,.item-breakdown{background:#fff;border-radius:12px;padding:12px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.bin-row,.serial-row,.item-row{display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid #f3f4f6}' +
            '.bin-row:last-child,.serial-row:last-child,.item-row:last-child{border-bottom:none}' +
            '.bin-info,.item-info{flex:1}' +
            '.bin-status,.item-status{font-size:12px;color:#6b7280;margin-top:2px}' +
            '.bin-qty,.item-qty{font-size:18px;font-weight:600;color:#059669}' +
            '.serial-row .serial-num{font-family:monospace;font-weight:500}' +
            '.serial-row .serial-bin{color:#6b7280;font-size:13px}' +

            // Pagination
            '.pagination{display:flex;justify-content:center;align-items:center;gap:16px;margin-top:16px;padding:16px}' +
            '.page-btn{background:#2563eb;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:500}' +
            '.page-info{color:#6b7280;font-size:14px}' +

            // Empty State
            '.empty-state{text-align:center;padding:40px 20px}' +
            '.empty-state.small{padding:20px}' +
            '.empty-icon{font-size:48px;margin-bottom:12px}' +
            '.empty-text{font-size:16px;color:#6b7280}' +

            // Quantity Detail
            '.summary-card{background:linear-gradient(135deg,#059669,#10b981);border-radius:16px;padding:24px;text-align:center;margin-bottom:20px}' +
            '.summary-total .summary-num{font-size:48px;font-weight:700;color:#fff}' +
            '.summary-total .summary-label{font-size:14px;color:rgba(255,255,255,.9);margin-top:4px}' +
            '.qty-list{display:flex;flex-direction:column;gap:10px}' +
            '.qty-card{background:#fff;border-radius:12px;padding:16px;text-decoration:none;display:flex;justify-content:space-between;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.qty-card:active{background:#f9fafb}' +
            '.qty-item-info{flex:1}' +
            '.qty-item-name{font-size:15px;font-weight:600;color:#1a365d}' +
            '.qty-item-desc{font-size:13px;color:#6b7280;margin-top:2px}' +
            '.qty-item-tags{margin-top:6px;display:flex;gap:6px}' +
            '.qty-numbers{display:flex;gap:16px;text-align:right}' +
            '.qty-onhand,.qty-available{min-width:60px}' +
            '.qty-value{font-size:20px;font-weight:700;color:#1a365d}' +
            '.qty-value.available{color:#059669}' +
            '.qty-label{font-size:11px;color:#6b7280}' +

            // Cycle Count
            '.cycle-header{text-align:center;margin-bottom:16px}' +
            '.cycle-header.cycle-header-row{display:flex;justify-content:space-between;align-items:center;text-align:left}' +
            '.create-cc-btn{background:#2563eb;color:#fff;padding:10px 18px;border-radius:10px;font-size:14px;font-weight:600;text-decoration:none;white-space:nowrap}' +
            '.create-cc-btn:active{opacity:.85}' +
            '.back-link{display:inline-block;margin-bottom:12px;font-size:14px;color:#2563eb;text-decoration:none;font-weight:500}' +
            '.back-link:active{opacity:.7}' +
            '.cycle-title{font-size:20px;font-weight:700;color:#1a365d}' +
            '.filter-tabs{display:flex;gap:8px;margin-bottom:16px}' +
            '.filter-tab{flex:1;padding:12px;text-align:center;border-radius:12px;background:#fff;color:#6b7280;text-decoration:none;font-weight:600;font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.filter-tab.active{background:#2563eb;color:#fff}' +

            // Multi-select
            '.cycle-card-wrap{display:flex;align-items:center;gap:10px}' +
            '.cycle-select-cb{width:22px;height:22px;min-width:22px;accent-color:#2563eb;cursor:pointer}' +
            '.multi-select-bar{position:fixed;bottom:60px;left:50%;transform:translateX(-50%);background:#1a365d;color:#fff;padding:10px 16px;border-radius:12px;font-size:14px;font-weight:600;box-shadow:0 4px 20px rgba(0,0,0,.25);z-index:900;display:none;white-space:nowrap;max-width:90%}' +
            '.multi-select-bar.visible{display:flex;align-items:center;gap:12px}' +
            '.multi-select-info{flex-shrink:0}' +
            '.multi-select-btn{background:#059669;color:#fff;border:none;padding:8px 16px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}' +
            '.multi-select-btn:active{opacity:.8}' +
            '.multi-select-status{position:fixed;bottom:110px;left:50%;transform:translateX(-50%);padding:10px 20px;border-radius:10px;font-size:13px;font-weight:500;z-index:900;display:none;max-width:90%;text-align:center;box-shadow:0 4px 16px rgba(0,0,0,.15)}' +
            '.multi-select-status.visible{display:block}' +
            '.multi-select-status.saving{background:#fef3c7;color:#92400e}' +
            '.multi-select-status.success{background:#d1fae5;color:#059669}' +
            '.multi-select-status.error{background:#fee2e2;color:#dc2626}' +
            '.cc-record-card{background:#fff;border-radius:12px;padding:14px;margin-bottom:10px;box-shadow:0 2px 8px rgba(0,0,0,.06)}' +
            '.cc-header{display:flex;justify-content:space-between;align-items:center;cursor:pointer;user-select:none}' +
            '.cc-header-left{display:flex;align-items:center;gap:8px;flex-wrap:wrap}' +
            '.cc-chevron{font-size:11px;color:#9ca3af;transition:transform .2s;display:inline-block}' +
            '.cc-chevron.open{transform:rotate(90deg)}' +
            '.cc-title{font-size:15px;font-weight:700;color:#1a365d}' +
            '.cc-count{font-size:11px;color:#9ca3af}' +
            '.cc-adj-tag{font-size:10px;background:#d1fae5;color:#065f46;padding:1px 6px;border-radius:4px;font-weight:600}' +
            '.cc-date{font-size:12px;color:#6b7280;flex-shrink:0}' +
            '.cc-memo{font-size:13px;color:#6b7280;margin-top:4px}' +
            '.cc-body{max-height:0;overflow:hidden;transition:max-height .3s ease}' +
            '.cc-body.open{max-height:5000px;margin-top:10px}' +
            '.tag.cc-status{font-size:11px;padding:3px 10px;border-radius:10px;font-weight:600}' +
            '.tag.cc-status.inprogress{background:#dbeafe;color:#2563eb}' +
            '.tag.cc-status.approved{background:#d1fae5;color:#059669}' +
            '.tag.cc-status.rejected{background:#fee2e2;color:#dc2626}' +
            '.tag.cc-status.adjusted{background:#ede9fe;color:#7c3aed}' +
            // Lines table
            '.cc-lines{border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;margin-bottom:10px}' +
            '.cc-line{display:flex;align-items:center;padding:6px 8px;border-bottom:1px solid #f3f4f6}' +
            '.cc-line:last-child{border-bottom:none}' +
            '.cc-line-head{background:#f9fafb;font-size:11px;font-weight:600;color:#6b7280;text-transform:uppercase;padding:8px}' +
            '.cc-col-item{flex:2;font-size:13px;min-width:0;overflow:hidden;text-overflow:ellipsis}' +
            '.cc-col-num{flex:1;text-align:center;font-size:13px}' +
            '.cc-input{width:100%;max-width:56px;padding:4px;border:1px solid #d1d5db;border-radius:6px;text-align:center;font-size:13px;background:#fff}' +
            '.cc-input:focus{outline:none;border-color:#2563eb}' +
            '.cc-var{font-weight:600}' +
            '.cc-var.neg{color:#dc2626}' +
            '.cc-var.pos{color:#059669}' +
            '.cc-sn{font-size:10px;background:#e0e7ff;color:#4338ca;padding:1px 5px;border-radius:4px;font-weight:600}' +
            '.cc-bin{font-size:11px;color:#6b7280;margin-top:2px}' +
            '.cc-inv-detail{padding:4px 12px 8px;background:#f8fafc;border-bottom:1px solid #f0f0f0;display:flex;flex-wrap:wrap;align-items:center;gap:6px}' +
            '.cc-inv-label{font-size:11px;color:#6b7280;font-weight:600;margin-right:4px}' +
            '.cc-inv-num{font-size:11px;background:#e0e7ff;color:#4338ca;padding:2px 8px;border-radius:4px;font-weight:500}' +
            '.cc-no-lines{text-align:center;color:#9ca3af;font-size:13px;padding:12px}' +
            // Actions
            '.cc-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}' +
            '.cc-approve-btn{background:#059669;color:#fff;padding:6px 14px;border-radius:8px;border:none;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}' +
            '.cc-approve-btn:active{opacity:.8}' +
            '.cc-approve-btn:disabled{opacity:.6;cursor:not-allowed}' +
            '.cc-reject-btn{background:#dc2626;color:#fff;padding:6px 14px;border-radius:8px;border:none;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}' +
            '.cc-reject-btn:active{opacity:.8}' +
            '.cc-reject-btn:disabled{opacity:.6;cursor:not-allowed}' +
            '.cc-adjust-btn{background:#f59e0b;color:#fff;padding:6px 14px;border-radius:8px;border:none;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}' +
            '.cc-adjust-btn:active{opacity:.8}' +
            '.cc-adjust-btn:disabled{opacity:.6;cursor:not-allowed}' +
            '.cc-adjust-btn.created{background:#d1fae5;color:#059669;cursor:default}' +
            '.cc-save-btn{background:#6366f1;color:#fff;padding:6px 14px;border-radius:8px;border:none;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}' +
            '.cc-save-btn:active{opacity:.8}' +
            '.cc-save-btn:disabled{opacity:.6;cursor:not-allowed}' +
            '.cc-delete-btn{background:#dc2626;color:#fff;padding:6px 14px;border-radius:8px;border:none;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}' +
            '.cc-delete-btn:active{opacity:.8}' +
            '.cc-delete-btn:disabled{opacity:.6;cursor:not-allowed}' +
            '.cc-open-btn{background:#2563eb;color:#fff;padding:6px 14px;border-radius:8px;text-decoration:none;font-size:12px;font-weight:600;white-space:nowrap}' +
            '.cc-open-btn:active{opacity:.8}' +
            '.cc-adj-link{background:#059669;color:#fff;padding:6px 14px;border-radius:8px;text-decoration:none;font-size:12px;font-weight:600;white-space:nowrap;display:inline-block}' +
            '.cc-adj-link:active{opacity:.8}' +
            '.cc-msg{font-size:12px;margin-top:6px;display:none}' +
            '.cc-msg.saving{display:block;color:#6366f1}' +
            '.cc-msg.success{display:block;color:#059669}' +
            '.cc-msg.error{display:block;color:#dc2626}' +
            '.cc-view-link{color:#fff;background:#2563eb;padding:4px 12px;border-radius:6px;text-decoration:none;font-size:12px;font-weight:600;margin-left:8px;display:inline-block}' +
            '.cc-view-link:active{opacity:.8}' +

            // Cycle Count Expand
            '.cycle-card{cursor:pointer;position:relative;flex:1;min-width:0}' +
            '.cycle-chevron{font-size:12px;color:#9ca3af;transition:transform .3s;margin-left:8px;flex-shrink:0}' +
            '.cycle-chevron.open{transform:rotate(180deg)}' +
            '.cycle-expand{max-height:0;overflow:hidden;transition:max-height .4s ease}' +
            '.cycle-expand.open{max-height:2000px;overflow:visible}' +
            '.cycle-form{background:#fff;border-radius:0 0 12px 12px;padding:12px;margin-top:-4px;box-shadow:0 2px 8px rgba(0,0,0,.06);border-top:1px solid #e5e7eb}' +
            '.cycle-row{display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid #f3f4f6;gap:8px;flex-wrap:wrap}' +
            '.cycle-row:last-child{border-bottom:none}' +
            '.cycle-label{font-size:13px;color:#6b7280;font-weight:500;flex-shrink:0}' +
            '.cycle-value{font-size:14px;font-weight:600;color:#1a365d;text-align:right;word-break:break-word}' +
            '.cycle-value.negative{color:#dc2626}' +
            '.cycle-value.positive{color:#059669}' +
            '.cycle-value.zero{color:#6b7280}' +
            '.cycle-count-input{width:90px;max-width:40%;padding:8px 6px;border:2px solid #e5e7eb;border-radius:8px;font-size:15px;text-align:center;outline:none;box-sizing:border-box}' +
            '.cycle-count-input:focus{border-color:#2563eb}' +
            '.cycle-serial-section{padding:10px 0;border-bottom:1px solid #f3f4f6;overflow-x:auto}' +
            '.cycle-serial-row{display:flex;align-items:center;gap:8px;padding:6px 0;min-width:0}' +
            '.cycle-serial-cb{width:20px;height:20px;min-width:20px;accent-color:#2563eb;cursor:pointer}' +
            '.cycle-serial-num{font-family:monospace;font-size:13px;font-weight:500;color:#1a365d;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
            '.cycle-serial-bin{font-size:11px;color:#6b7280;flex-shrink:0}' +
            '.cycle-actions{display:flex;gap:8px;padding-top:12px;flex-wrap:wrap}' +
            '.cycle-btn{flex:1;min-width:0;padding:11px 8px;border:none;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer;transition:opacity .2s;white-space:nowrap;text-align:center}' +
            '.cycle-btn:active{opacity:.8}' +
            '.cycle-btn.save{background:#2563eb;color:#fff}' +
            '.cycle-btn.adjust{background:#059669;color:#fff}' +
            '.cycle-status{text-align:center;padding:8px;margin-top:10px;border-radius:8px;font-size:12px;font-weight:500;min-height:0;word-break:break-word}' +
            '.cycle-status:empty{display:none}' +
            '.cycle-status.saving{background:#fef3c7;color:#92400e}' +
            '.cycle-status.success{background:#d1fae5;color:#059669}' +
            '.cycle-status.error{background:#fee2e2;color:#dc2626}' +
            '.cycle-bin-select{width:100%;padding:8px;border:1px solid #ddd;border-radius:6px;font-size:14px}' +
            '.cycle-serial-add-section{margin-top:10px;padding:10px;background:#f0f7ff;border-radius:6px}' +
            '.cycle-serial-add-row{display:flex;gap:8px;margin-bottom:8px}' +
            '.cycle-serial-input{flex:1;padding:8px;border:1px solid #ddd;border-radius:6px;font-size:14px}' +
            '.cycle-btn.add-serial{background:#2196F3;color:#fff;border:none;padding:8px 16px;border-radius:6px;white-space:nowrap;flex:none;min-width:auto}' +
            '.cycle-new-serials-list{display:flex;flex-wrap:wrap;gap:6px}' +
            '.cycle-new-serial-tag{background:#e3f2fd;padding:4px 10px;border-radius:12px;font-size:13px;display:flex;align-items:center;gap:4px}' +
            '.cycle-new-serial-tag .remove-serial{color:#d32f2f;cursor:pointer;font-weight:bold;text-decoration:none}' +
            '.bin-item-section{border-bottom:2px solid #e5e7eb;padding-bottom:12px;margin-bottom:12px}' +
            '.bin-item-section:last-child{border-bottom:none;margin-bottom:0}' +
            '.bin-item-header{font-size:14px;font-weight:700;color:#1a365d;padding:8px 10px;background:#f0f4ff;border-radius:8px;margin-bottom:8px;word-break:break-all;display:flex;align-items:center;gap:8px}' +
            '.bin-item-select-cb{width:18px;height:18px;cursor:pointer;flex-shrink:0}' +
            '@media(max-width:400px){' +
            '.cycle-form{padding:10px 8px}' +
            '.cycle-row{padding:8px 0}' +
            '.cycle-label{font-size:12px}' +
            '.cycle-value{font-size:13px}' +
            '.cycle-count-input{width:80px;font-size:14px;padding:6px 4px}' +
            '.cycle-btn{font-size:12px;padding:10px 6px}' +
            '.cycle-serial-num{font-size:12px}' +
            '.bin-item-header{font-size:13px;padding:6px 8px}' +
            '}' +

            // Footer
            '.bottom-footer{position:fixed;bottom:0;left:0;right:0;background:#fff;padding:12px;text-align:center;font-size:12px;color:#9ca3af;border-top:1px solid #e5e7eb}' +

            // Responsive
            '@media(min-width:768px){.main-content{max-width:700px}.location-grid{grid-template-columns:repeat(3,1fr)}}' +

            '</style>';
        }

        return {onRequest: onRequest};
    });
