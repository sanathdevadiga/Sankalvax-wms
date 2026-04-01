/**
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 */
/**
 * WMS Labels Suitelet
 * Script ID: customscript_wms_labels_sl
 * Deploy ID: customdeploy_wms_labels_sl
 */
define(['N/search', 'N/record', 'N/runtime', 'N/url', 'N/cache', 'N/log', 'N/xml', 'N/format', 'N/config'],
    function(search, record, runtime, url, cache, log, xml, format, config) {

        // Cache Configuration
        var CACHE_NAME = 'WMS_LABELS_CACHE';
        var GLOBAL_CACHE_NAME = 'WMS_GLOBAL';
        var CACHE_TTL = 28800; // 8 hours

        // Global WMS Location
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
            } catch(e) {
                log.debug('setGlobalLocation error', e.message);
            }
        }

        function getCache() {
            return cache.getCache({name: CACHE_NAME, scope: cache.Scope.PRIVATE});
        }

        function setSession(key, data) {
            var wmsCache = getCache();
            var userId = runtime.getCurrentUser().id;
            wmsCache.put({
                key: 'labels_' + userId + '_' + key,
                value: JSON.stringify(data),
                ttl: CACHE_TTL
            });
        }

        function getSession(key) {
            try {
                var wmsCache = getCache();
                var userId = runtime.getCurrentUser().id;
                var data = wmsCache.get({key: 'labels_' + userId + '_' + key});
                return data ? JSON.parse(data) : null;
            } catch(e) {
                return null;
            }
        }

        function onRequest(context) {
            var request = context.request;
            var response = context.response;
            var params = request.parameters;
            var action = params.action || 'location';

            try {
                log.debug('Labels Suitelet', 'Action: ' + action);

                switch(action) {
                    case 'location':
                        renderLocationSelection(response);
                        break;
                    case 'set_location':
                        setLocation(request, response);
                        break;
                    case 'list':
                        renderIFList(response, params);
                        break;
                    case 'print_label':
                        printLabel(request, response, params);
                        break;
                    default:
                        renderLocationSelection(response);
                }
            } catch(e) {
                log.error('Labels Suitelet Error', e);
                response.write('<html><body><h1>Error</h1><p>' + e.message + '</p></body></html>');
            }
        }

        // ==================== LOCATION SELECTION ====================
        function renderLocationSelection(response) {
            var globalLoc = getGlobalLocation();
            if (globalLoc && globalLoc.id) {
                setSession('labels_location', {
                    id: globalLoc.id,
                    name: globalLoc.name,
                    timestamp: new Date().getTime()
                });
                response.write('<script>window.location.href="' + getSuiteletUrl('list') + '";</script>');
                return;
            }

            var html = getHeader('Select Location', false);

            html += '<div class="location-page">';
            html += '<div class="page-title">';
            html += '<h1>Labels</h1>';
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

            setSession('labels_location', {
                id: locationId,
                name: locationName,
                timestamp: new Date().getTime()
            });

            setGlobalLocation(locationId, locationName);

            response.write('<script>window.location.href="' + getSuiteletUrl('list') + '";</script>');
        }

        // ==================== IF LIST ====================
        function renderIFList(response, params) {
            var locationSession = getSession('labels_location');

            if (!locationSession || !locationSession.id) {
                var globalLoc = getGlobalLocation();
                if (globalLoc && globalLoc.id) {
                    locationSession = { id: globalLoc.id, name: globalLoc.name };
                    setSession('labels_location', locationSession);
                }
            }

            if (!locationSession || !locationSession.id) {
                response.write('<script>window.location.href="' + getSuiteletUrl('location') + '";</script>');
                return;
            }

            var html = getHeader('Labels', true);

            // Location Header
            html += '<div class="locked-location-bar">';
            html += '<div class="location-info">';
            html += '<span class="location-icon">📍</span>';
            html += '<span class="location-text">' + locationSession.name + '</span>';
            html += '</div>';
            html += '<a href="' + getSuiteletUrl('location') + '" class="change-location-btn">Change</a>';
            html += '</div>';

            // Get filter params
            var filterStatus = params.status || 'packed';
            var searchQuery = params.q || '';

            // Search Box - use hidden inputs for script/deploy params since GET form replaces query string
            var baseUrl = url.resolveScript({
                scriptId: 'customscript_wms_labels_sl',
                deploymentId: 'customdeploy_wms_labels_sl',
                returnExternalUrl: false
            });
            // Extract script and deploy params from URL
            var scriptParam = baseUrl.match(/script=([^&]*)/);
            var deployParam = baseUrl.match(/deploy=([^&]*)/);

            html += '<div class="search-box">';
            html += '<form method="GET" action="/app/site/hosting/scriptlet.nl" style="display:flex;gap:8px;">';
            if (scriptParam) html += '<input type="hidden" name="script" value="' + scriptParam[1] + '">';
            if (deployParam) html += '<input type="hidden" name="deploy" value="' + deployParam[1] + '">';
            html += '<input type="hidden" name="action" value="list">';
            html += '<input type="hidden" name="status" value="' + filterStatus + '">';
            html += '<input type="text" name="q" class="search-input" placeholder="Search IF# or SO#..." value="' + escapeHtml(searchQuery) + '">';
            html += '<button type="submit" class="btn btn-primary btn-sm">Search</button>';
            if (searchQuery) {
                html += '<a href="' + getSuiteletUrl('list', {status: filterStatus}) + '" class="btn btn-secondary btn-sm">Clear</a>';
            }
            html += '</form>';
            html += '</div>';

            // Filter tabs
            html += '<div class="filter-tabs">';
            html += '<a href="' + getSuiteletUrl('list', {status: 'all', q: searchQuery}) + '" class="filter-tab ' + (filterStatus === 'all' ? 'active' : '') + '">All</a>';
            html += '<a href="' + getSuiteletUrl('list', {status: 'packed', q: searchQuery}) + '" class="filter-tab ' + (filterStatus === 'packed' ? 'active' : '') + '">Packed</a>';
            html += '<a href="' + getSuiteletUrl('list', {status: 'shipped', q: searchQuery}) + '" class="filter-tab ' + (filterStatus === 'shipped' ? 'active' : '') + '">Shipped</a>';
            html += '</div>';

            html += '<div class="content-section">';
            html += '<h2>Item Fulfillments</h2>';

            var fulfillments = getItemFulfillments(locationSession.id, filterStatus, searchQuery);

            if (fulfillments.length === 0) {
                html += '<div class="empty-state">';
                html += '<div class="empty-icon">🏷️</div>';
                html += '<div class="empty-text">No fulfillments found</div>';
                html += '</div>';
            } else {
                html += '<div class="if-list">';
                fulfillments.forEach(function(ff) {
                    var statusClass = ff.status === 'Shipped' ? 'status-completed' : 'status-progress';

                    html += '<div class="if-card">';
                    html += '<div class="if-header">';
                    html += '<div class="if-info">';
                    html += '<div class="if-title">' + ff.tranId + '</div>';
                    html += '<div class="if-subtitle">' + ff.customerName + '</div>';
                    html += '</div>';
                    html += '<div class="if-status ' + statusClass + '">' + ff.status + '</div>';
                    html += '</div>';

                    html += '<div class="if-details-grid">';
                    html += '<div class="if-detail"><span class="detail-label">Date</span><span class="detail-value">' + ff.date + '</span></div>';
                    html += '<div class="if-detail"><span class="detail-label">SO #</span><span class="detail-value">' + ff.soNumber + '</span></div>';
                    html += '<div class="if-detail"><span class="detail-label">Items</span><span class="detail-value">' + ff.itemCount + '</span></div>';
                    html += '<div class="if-detail"><span class="detail-label">Qty</span><span class="detail-value">' + ff.totalQty + '</span></div>';
                    html += '</div>';

                    // Print Label Button
                    html += '<div class="if-actions">';
                    html += '<button onclick="printLabel(\'' + ff.id + '\')" class="btn btn-primary btn-sm">';
                    html += '<span class="btn-icon">🖨️</span> Print Label';
                    html += '</button>';
                    html += '</div>';

                    html += '</div>';
                });
                html += '</div>';
            }

            html += '</div>';

            // Print Label Script
            html += '<script>';
            html += 'function printLabel(ifId) {';
            html += '  var printUrl = "' + getSuiteletUrl('print_label') + '&if_id=" + ifId;';
            html += '  window.open(printUrl, "_blank");';
            html += '}';
            html += '</script>';

            html += getFooter();
            response.write(html);
        }

        function getItemFulfillments(locationId, filterStatus, searchQuery) {
            var fulfillments = [];

            log.debug('getItemFulfillments', 'locationId: ' + locationId + ', filterStatus: ' + filterStatus + ', searchQuery: ' + searchQuery);

            try {
                var filters = [
                    ['mainline', 'is', 'T']
                ];

                // Add status filter (only for specific statuses, not for 'all')
                if (filterStatus === 'packed') {
                    filters.push('AND');
                    filters.push(['status', 'anyof', 'ItemShip:B']);
                } else if (filterStatus === 'shipped') {
                    filters.push('AND');
                    filters.push(['status', 'anyof', 'ItemShip:C']);
                }
                // For 'all' - don't add status filter, show all IFs

                // Add location filter if provided
                if (locationId) {
                    filters.push('AND');
                    filters.push(['location', 'anyof', locationId]);
                }

                // Add search filter for IF# or SO#
                if (searchQuery) {
                    filters.push('AND');
                    filters.push([
                        ['tranid', 'contains', searchQuery],
                        'OR',
                        ['createdfrom.tranid', 'contains', searchQuery]
                    ]);
                }

                log.debug('IF Search filters', JSON.stringify(filters));

                var ifSearch = search.create({
                    type: search.Type.ITEM_FULFILLMENT,
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'tranid'}),
                        search.createColumn({name: 'trandate', sort: search.Sort.DESC}),
                        search.createColumn({name: 'status'}),
                        search.createColumn({name: 'entity'}),
                        search.createColumn({name: 'createdfrom'})
                    ]
                });

                var searchCount = ifSearch.runPaged().count;
                log.debug('IF Search count', searchCount);

                ifSearch.run().each(function(result) {
                    try {
                        var statusText = result.getText('status') || 'Unknown';
                        var customerName = result.getText('entity') || '';
                        var tranId = result.getValue('tranid') || '';
                        var tranDate = result.getValue('trandate') || '';
                        // Use getText to get SO tranid directly - no lookup needed
                        var soNumber = result.getText('createdfrom') || '';

                        fulfillments.push({
                            id: result.id,
                            tranId: tranId,
                            date: tranDate,
                            status: statusText,
                            customerName: customerName,
                            soNumber: soNumber,
                            itemCount: '-',
                            totalQty: '-'
                        });
                    } catch(rowErr) {
                        log.error('Error processing IF row', rowErr);
                    }

                    return fulfillments.length < 100;
                });

                log.debug('getItemFulfillments result', 'Found ' + fulfillments.length + ' fulfillments');
            } catch(e) {
                log.error('Error getting item fulfillments', e);
            }

            return fulfillments;
        }

        // ==================== PRINT LABEL ====================
        function printLabel(request, response, params) {
            try {
                var ifId = params.if_id;
                log.debug('printLabel START', 'IF ID: ' + ifId);

                if (!ifId) {
                    response.write('<html><body><h1>Error</h1><p>No IF ID provided</p></body></html>');
                    return;
                }

                var ifRecord = record.load({ type: record.Type.ITEM_FULFILLMENT, id: ifId });
                log.debug('printLabel', 'IF Record loaded');

                var tranid = ifRecord.getValue({ fieldId: 'tranid' }) || '';
                var lineCount = ifRecord.getLineCount({ sublistId: 'item' }) || 0;
                var locationId = ifRecord.getSublistValue({ sublistId: 'item', fieldId: 'location', line: 0 });

                log.debug('printLabel', 'tranid: ' + tranid + ', lineCount: ' + lineCount + ', locationId: ' + locationId);

                // Get location address from standard location field
                var locAddress = '';
                var locationName = '';
                if (locationId) {
                    try {
                        var locRecord = record.load({ type: 'location', id: locationId });
                        locationName = locRecord.getValue({ fieldId: 'name' }) || '';
                        locAddress = locRecord.getValue({ fieldId: 'mainaddress_text' }) || '';
                    } catch(e) {
                        log.debug('Error getting location', e.message);
                    }
                }

                var shipaddress = ifRecord.getValue({ fieldId: 'shipaddress' }) || '';
                var shipcountry = ifRecord.getText({ fieldId: 'shipcountry' }) || '';
                var sourceId = ifRecord.getValue({ fieldId: 'createdfrom' });

                log.debug('printLabel', 'shipaddress length: ' + shipaddress.length + ', shipcountry: ' + shipcountry);

                // Get source transaction details
                var otherrefnum = '';
                var soTranId = '';
                if (sourceId) {
                    try {
                        var soValues = search.lookupFields({
                            type: search.Type.TRANSACTION,
                            id: sourceId,
                            columns: ['otherrefnum', 'tranid']
                        });
                        otherrefnum = soValues.otherrefnum || '';
                        soTranId = soValues.tranid || '';
                    } catch(e) {
                        log.debug('Error getting SO values', e.message);
                    }
                }

                // Escape special characters for XML
                shipaddress = escapeXml(shipaddress);
                locAddress = escapeXml(locAddress);
                shipcountry = escapeXml(shipcountry);
                tranid = escapeXml(tranid);
                otherrefnum = escapeXml(otherrefnum);
                soTranId = escapeXml(soTranId);
                locationName = escapeXml(locationName);

                // Get company logo
                var companyLogoUrl = getCompanyLogoUrl();

                // Build PDF XML
                var pdfXml = '<?xml version="1.0"?>\n<!DOCTYPE pdf PUBLIC "-//big.faceless.org//report" "report-1.1.dtd">\n';
                pdfXml += '<pdf><head>';
                pdfXml += '<macrolist><macro id="nlheader">';
                pdfXml += '<table align="right" class="header" style="width: 100%;text-align:right" >';
                pdfXml += '<tr>';
                pdfXml += '<td align="left" style="width: 45%;" ><b style="font-size:10pt;white-space: pre-wrap; word-break: break-word;">Ship From:</b><br/>' + locAddress.replace(/\r?\n/g, '<br/>') + '</td>';
                pdfXml += '<td align="left" style="width: 40%;" ><b style="font-size:10pt;">Ship To:</b><br/>' + shipaddress.replace(/\r?\n/g, '<br/>') + '</td>';
                pdfXml += '<td align="left" style="width: 10%;" ><p align="left">Package: <pagenumber/> of <totalpages/><br/>Country: ' + shipcountry + '<br/>Date: ' + getFormattedDate() + '</p></td>';
                pdfXml += '<td align="right" style="width: 5%;" >';
                if (companyLogoUrl) {
                    pdfXml += '<img src="' + companyLogoUrl + '" style="width: 50px; height: 50px; vertical-align: top;"/>';
                }
                pdfXml += '</td>';
                pdfXml += '</tr></table></macro></macrolist></head>';

                pdfXml += '<body header="nlheader" header-height="20%" style="font-family: Open Sans, Helvetica, sans-serif;" font-size="8" padding="0.2in 0.1in 0.1in 0.1in" size="148mm 105mm">';

                for (var i = 0; i < lineCount; i++) {
                    var itemName = '';
                    var quantity = 0;
                    var itemDescription = '';
                    var units = '';
                    var isserial = false;

                    try {
                        itemName = ifRecord.getSublistValue({ sublistId: 'item', fieldId: 'itemname', line: i }) || '';
                    } catch(e) { log.debug('Error getting itemName', e.message); }

                    try {
                        quantity = ifRecord.getSublistValue({ sublistId: 'item', fieldId: 'quantity', line: i }) || 0;
                    } catch(e) { log.debug('Error getting quantity', e.message); }

                    try {
                        itemDescription = ifRecord.getSublistValue({ sublistId: 'item', fieldId: 'itemdescription', line: i }) || '';
                    } catch(e) { log.debug('Error getting itemDescription', e.message); }

                    try {
                        units = ifRecord.getSublistText({ sublistId: 'item', fieldId: 'units', line: i }) || '';
                    } catch(e) { log.debug('Error getting units', e.message); }

                    try {
                        isserial = ifRecord.getSublistValue({ sublistId: 'item', fieldId: 'isserial', line: i });
                    } catch(e) { log.debug('Error getting isserial', e.message); }

                    var serialIndicator = (isserial === 'T' || isserial === 'true' || isserial === true) ? 'Y' : 'N';

                    // Sanitize barcode values - limit length and remove problematic chars
                    var barcodeItemName = sanitizeBarcodeValue(itemName, 40);
                    var barcodeQuantity = sanitizeBarcodeValue(String(quantity), 20);
                    var barcodeOtherRefNum = sanitizeBarcodeValue(otherrefnum, 30);
                    var barcodeTranId = sanitizeBarcodeValue(tranid, 30);
                    var barcodeSoTranId = sanitizeBarcodeValue(soTranId, 30);

                    // Escape display values
                    var displayDescription = escapeXml(itemDescription).substring(0, 200);
                    var displayUnits = escapeXml(units);

                    log.debug('printLabel Line ' + i, 'itemName: ' + itemName + ', barcodeItemName: ' + barcodeItemName);

                    pdfXml += '<table style="page-break-after: always;page-break-inside:avoid;margin:0;padding:0;table-layout: fixed;">';

                    // Row 1: Item Number
                    pdfXml += '<tr width="100%">';
                    pdfXml += '<td colspan="2" width="66.66%" style="text-align: center; vertical-align: top;"><b style="font-size:10pt;">Item Number</b></td>';
                    pdfXml += '<td width="33.33%" style="text-align: right; vertical-align: top;"><b style="font-size:10pt;">Quantity</b></td>';
                    pdfXml += '</tr>';

                    pdfXml += '<tr width="100%">';
                    pdfXml += '<td colspan="2" width="66.66%" style="text-align: center; vertical-align: top;">';
                    if (barcodeItemName) {
                        pdfXml += '<barcode style="width:50mm; height:12mm;" codetype="code128" showtext="true" value="' + escapeXml(barcodeItemName) + '"></barcode>';
                    } else {
                        pdfXml += '<p style="font-size:9pt;">N/A</p>';
                    }
                    pdfXml += '</td>';
                    pdfXml += '<td width="33.33%" style="text-align: right; vertical-align: top;">';
                    pdfXml += '<barcode style="width:40mm; height:12mm;" codetype="code128" align="right" showtext="true" value="' + escapeXml(barcodeQuantity) + '"></barcode>';
                    pdfXml += '</td>';
                    pdfXml += '</tr>';

                    // Row 2: Description
                    pdfXml += '<tr width="100%">';
                    pdfXml += '<td colspan="3" width="100%"><b style="font-size:10pt;">Description</b></td>';
                    pdfXml += '</tr>';
                    pdfXml += '<tr width="100%">';
                    pdfXml += '<td colspan="3" width="100%"><p align="left" style="font-size:9pt;">' + displayDescription + '</p></td>';
                    pdfXml += '</tr>';

                    // Row 3: Serial & Units
                    pdfXml += '<tr width="100%">';
                    pdfXml += '<td width="33.33%"><b style="font-size:10pt;">Serial Required: ' + serialIndicator + '</b></td>';
                    pdfXml += '<td width="33.33%" style="text-align:center;"><b style="font-size:10pt;">Units: ' + displayUnits + '</b></td>';
                    pdfXml += '<td width="33.33%" style="text-align:right;"><b style="font-size:10pt;">Line: ' + (i + 1) + ' of ' + lineCount + '</b></td>';
                    pdfXml += '</tr>';

                    // Row 4: Customer PO & Fulfillment Number
                    pdfXml += '<tr width="100%">';
                    pdfXml += '<td width="50%" style="text-align: left; vertical-align: top;"><b style="font-size:10pt;">Customer PO</b></td>';
                    pdfXml += '<td width="50%" style="text-align: right; vertical-align: top;"><b style="font-size:10pt;">Fulfillment #</b></td>';
                    pdfXml += '</tr>';

                    pdfXml += '<tr width="100%">';
                    pdfXml += '<td width="50%" style="text-align: left; vertical-align: top;">';
                    if (barcodeOtherRefNum) {
                        pdfXml += '<barcode align="left" style="width:45mm; height:10mm;" codetype="code128" showtext="true" value="' + escapeXml(barcodeOtherRefNum) + '"></barcode>';
                    } else {
                        pdfXml += '<p style="font-size:9pt;">N/A</p>';
                    }
                    pdfXml += '</td>';
                    pdfXml += '<td width="50%" style="text-align: right; vertical-align: top;">';
                    if (barcodeTranId) {
                        pdfXml += '<barcode align="right" style="width:45mm; height:10mm;" codetype="code128" showtext="true" value="' + escapeXml(barcodeTranId) + '"></barcode>';
                    } else {
                        pdfXml += '<p style="font-size:9pt;">N/A</p>';
                    }
                    pdfXml += '</td>';
                    pdfXml += '</tr>';

                    // Row 5: SO Number
                    if (barcodeSoTranId) {
                        pdfXml += '<tr width="100%">';
                        pdfXml += '<td width="50%" style="text-align: left; vertical-align: top;"><b style="font-size:10pt;">Sales Order</b></td>';
                        pdfXml += '<td width="50%" style="text-align: right; vertical-align: top;"></td>';
                        pdfXml += '</tr>';
                        pdfXml += '<tr width="100%">';
                        pdfXml += '<td width="50%" style="text-align: left; vertical-align: top;">';
                        pdfXml += '<barcode align="left" style="width:45mm; height:10mm;" codetype="code128" showtext="true" value="' + escapeXml(barcodeSoTranId) + '"></barcode>';
                        pdfXml += '</td>';
                        pdfXml += '<td width="50%"></td>';
                        pdfXml += '</tr>';
                    }

                    pdfXml += '</table>';
                }

                pdfXml += '</body></pdf>';

                log.debug('printLabel', 'PDF XML length: ' + pdfXml.length);

                response.renderPdf({ xmlString: pdfXml });

            } catch(e) {
                log.error('Error printing label', e);
                log.error('Error stack', e.stack);
                response.write('<html><body><h1>Error</h1><p>' + escapeXml(e.message) + '</p><p>Check script execution log for details.</p></body></html>');
            }
        }

        // Sanitize barcode values - limit length and keep only valid code128 characters
        function sanitizeBarcodeValue(value, maxLength) {
            if (!value) return '';
            // Convert to string and trim
            var str = String(value).trim();
            // Remove control characters and keep only printable ASCII
            str = str.replace(/[^\x20-\x7E]/g, '');
            // Limit length
            if (maxLength && str.length > maxLength) {
                str = str.substring(0, maxLength);
            }
            return str;
        }

        // ==================== HELPER FUNCTIONS ====================
        function escapeXml(str) {
            if (!str) return '';
            return String(str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&apos;');
        }

        function escapeHtml(str) {
            if (!str) return '';
            return String(str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
        }

        function getFormattedDate() {
            var today = new Date();
            return format.format({ value: today, type: format.Type.DATE }).replace(/\//g, '-');
        }

        function getCompanyLogoUrl() {
            try {
                var companyInfo = config.load({ type: config.Type.COMPANY_INFORMATION });
                var logoId = companyInfo.getValue({ fieldId: 'formlogo' });
                if (logoId) {
                    var logoFile = search.lookupFields({
                        type: 'file',
                        id: logoId,
                        columns: ['url']
                    });
                    var logoUrl = logoFile.url || '';
                    // Escape & to &amp; for XML
                    if (logoUrl) {
                        logoUrl = logoUrl.replace(/&/g, '&amp;');
                    }
                    return logoUrl;
                }
            } catch(e) {
                log.debug('Error getting company logo', e.message);
            }
            return '';
        }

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

        function getWMSHomeUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_suitelet',
                deploymentId: 'customdeploy_wms_suitelet'
            });
        }

        function getShippingSuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_shipping_sl',
                deploymentId: 'customdeploy_wms_shipping_sl'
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

        function getReturnSuiteletUrl() {
            return url.resolveScript({
                scriptId: 'customscript_wms_return_sl',
                deploymentId: 'customdeploy_wms_return_sl'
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
            html += '<a href="' + getPickingSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📋</span><span class="nav-item-text">Picking</span></a>';
            html += '<a href="' + getShippingSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">🚚</span><span class="nav-item-text">Shipping</span></a>';
            html += '<a href="' + getInventorySuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">📊</span><span class="nav-item-text">Inventory</span></a>';
            html += '<a href="' + getReturnSuiteletUrl() + '" class="nav-menu-item"><span class="nav-item-icon">↩️</span><span class="nav-item-text">Returns</span></a>';
            html += '<a href="' + getSuiteletUrl('list') + '" class="nav-menu-item active"><span class="nav-item-icon">🏷️</span><span class="nav-item-text">Labels</span></a>';
            html += '</div>';
            html += '<div class="nav-menu-footer">';
            html += '<div class="nav-footer-text">WMS v1.0</div>';
            html += '</div>';
            html += '</div>';

            if (showNav) {
                html += '<nav class="top-nav">';
                html += '<a href="' + getShippingSuiteletUrl() + '" class="nav-back">←</a>';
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
            return '</div></body></html>';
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
                .nav-back { color: white; text-decoration: none; font-size: 24px; width: 40px; }
                .nav-title { font-size: 18px; font-weight: 600; flex: 1; text-align: center; }

                /* Hamburger */
                .hamburger {
                    width: 40px; height: 40px;
                    background: none; border: none;
                    display: flex; flex-direction: column;
                    align-items: center; justify-content: center;
                    gap: 5px; cursor: pointer; padding: 8px;
                }
                .hamburger span {
                    display: block; width: 22px; height: 2px;
                    background: #fff; border-radius: 2px;
                }

                /* Nav Overlay & Menu */
                .nav-overlay {
                    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
                    background: rgba(0,0,0,0.5); z-index: 1999;
                    opacity: 0; visibility: hidden; transition: all 0.3s;
                }
                .nav-overlay.open { opacity: 1; visibility: visible; }
                .nav-menu {
                    position: fixed; top: 0; right: -280px; width: 280px; height: 100%;
                    background: #fff; z-index: 2000;
                    display: flex; flex-direction: column;
                    transition: right 0.3s ease;
                    box-shadow: -4px 0 20px rgba(0,0,0,0.15);
                }
                .nav-menu.open { right: 0; }
                .nav-menu-header {
                    background: linear-gradient(135deg, #1a365d, #2c5282);
                    padding: 24px 16px;
                    display: flex; align-items: center; gap: 12px;
                }
                .menu-user-avatar {
                    width: 48px; height: 48px; border-radius: 50%;
                    background: rgba(255,255,255,0.2);
                    display: flex; align-items: center; justify-content: center;
                    font-size: 18px; font-weight: 600; color: #fff;
                }
                .menu-user-info { flex: 1; }
                .menu-user-name { color: #fff; font-size: 16px; font-weight: 600; }
                .menu-user-role { color: rgba(255,255,255,0.7); font-size: 13px; }
                .nav-close {
                    width: 32px; height: 32px;
                    background: rgba(255,255,255,0.1); border: none;
                    border-radius: 50%; color: #fff; font-size: 18px; cursor: pointer;
                }
                .nav-menu-items { flex: 1; padding: 16px 0; overflow-y: auto; }
                .nav-menu-item {
                    display: flex; align-items: center;
                    padding: 14px 20px; text-decoration: none;
                    color: #1a365d; font-size: 16px; transition: background 0.2s;
                }
                .nav-menu-item:active { background: #f3f4f6; }
                .nav-menu-item.active { background: #eff6ff; }
                .nav-item-icon { width: 32px; font-size: 20px; }
                .nav-item-text { flex: 1; font-weight: 500; }
                .nav-menu-footer { padding: 16px 20px; border-top: 1px solid #e5e7eb; }
                .nav-footer-text { color: #9ca3af; font-size: 13px; text-align: center; }

                /* Location Bar */
                .locked-location-bar {
                    background: white; border-radius: 12px; padding: 12px 16px;
                    margin-bottom: 16px; display: flex;
                    justify-content: space-between; align-items: center;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                }
                .location-info { display: flex; align-items: center; gap: 8px; }
                .location-icon { font-size: 20px; }
                .location-text { font-weight: 600; color: #1e293b; }
                .change-location-btn { color: #3b82f6; text-decoration: none; font-size: 14px; font-weight: 500; }

                /* Search Box */
                .search-box {
                    background: white; border-radius: 12px; padding: 12px 16px;
                    margin-bottom: 12px; box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                }
                .search-input {
                    flex: 1; padding: 10px 14px; border: 1px solid #e2e8f0;
                    border-radius: 8px; font-size: 14px; outline: none;
                }
                .search-input:focus { border-color: #3b82f6; }
                .btn-secondary {
                    background: #f1f5f9; color: #475569;
                }

                /* Filter Tabs */
                .filter-tabs {
                    display: flex; gap: 8px; margin-bottom: 16px; padding: 4px;
                    background: #f1f5f9; border-radius: 10px;
                }
                .filter-tab {
                    flex: 1; padding: 10px 12px; text-align: center;
                    text-decoration: none; color: #64748b; font-size: 13px;
                    font-weight: 500; border-radius: 8px; transition: all 0.2s;
                }
                .filter-tab.active {
                    background: white; color: #1e293b;
                    box-shadow: 0 1px 3px rgba(0,0,0,0.1);
                }

                /* Content Section */
                .content-section {
                    background: white; border-radius: 16px; padding: 24px;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                }
                .content-section h2 { font-size: 18px; color: #1e293b; margin-bottom: 16px; }

                /* IF List */
                .if-list { display: flex; flex-direction: column; gap: 12px; }
                .if-card {
                    background: #f8fafc; border-radius: 12px; padding: 16px;
                    transition: all 0.2s;
                }
                .if-header {
                    display: flex; justify-content: space-between;
                    align-items: flex-start; margin-bottom: 12px;
                }
                .if-info { flex: 1; }
                .if-title { font-weight: 600; font-size: 16px; color: #1e293b; }
                .if-subtitle { font-size: 13px; color: #64748b; margin-top: 2px; }
                .if-status {
                    font-size: 11px; padding: 4px 10px; border-radius: 12px; font-weight: 500;
                }
                .status-progress { background: #dbeafe; color: #1e40af; }
                .status-completed { background: #dcfce7; color: #166534; }

                .if-details-grid {
                    display: grid; grid-template-columns: repeat(4, 1fr);
                    gap: 8px; margin-bottom: 12px;
                }
                .if-detail { display: flex; flex-direction: column; gap: 2px; }
                .detail-label { font-size: 11px; color: #94a3b8; }
                .detail-value { font-size: 13px; font-weight: 600; color: #475569; }

                .if-actions { display: flex; justify-content: flex-end; }
                .btn {
                    display: inline-flex; align-items: center; gap: 6px;
                    padding: 10px 16px; border-radius: 8px; text-decoration: none;
                    font-weight: 600; font-size: 14px; border: none; cursor: pointer;
                    transition: all 0.2s;
                }
                .btn-primary { background: #1a365d; color: white; }
                .btn-primary:hover { background: #2c5282; }
                .btn-sm { padding: 8px 12px; font-size: 13px; }
                .btn-icon { font-size: 14px; }

                /* Location Selection */
                .location-page { padding: 20px 0; }
                .page-title { text-align: center; margin-bottom: 24px; }
                .page-title h1 { font-size: 24px; color: #1e293b; margin-bottom: 8px; }
                .page-title p { color: #64748b; font-size: 14px; }
                .location-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
                .location-card {
                    background: white; border-radius: 16px; padding: 24px 16px;
                    text-align: center; text-decoration: none;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                    transition: transform 0.2s, box-shadow 0.2s;
                }
                .location-card:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 4px 16px rgba(0,0,0,0.1);
                }
                .location-card .location-icon { font-size: 36px; margin-bottom: 8px; }
                .location-card .location-name { font-size: 14px; font-weight: 600; color: #1e293b; }

                /* Empty State */
                .empty-state { text-align: center; padding: 40px 20px; }
                .empty-icon { font-size: 48px; margin-bottom: 12px; }
                .empty-text { color: #64748b; font-size: 14px; }
            `;
        }

        return {
            onRequest: onRequest
        };
    });
