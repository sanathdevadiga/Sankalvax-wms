/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
/**
 * WMS Picking Utility Functions
 * Shared helper functions for WMS Picking module
 */
define(['N/search', 'N/cache', 'N/url', 'N/runtime', 'N/log', 'N/format', 'N/record'],
    function(search, cache, url, runtime, log, format, record) {

        // ==================== SEARCH/DATA FUNCTIONS ====================

        /**
         * Get batch task statistics
         */
        function getBatchTaskStats(batchId) {
            var stats = {
                totalCount: 0,
                pickedCount: 0,
                orderCount: 0,
                soList: [],
                ifList: []
            };
            var soIds = {};
            var ifIds = {};
            var processedTaskIds = {};

            try {
                var taskSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: [['custrecord_wpt_batch', 'anyof', batchId]],
                    columns: [
                        'internalid',
                        'custrecord_wpt_status',
                        'custrecord_wpt_sales_order',
                        'custrecord_wpt_if_list',
                        search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'})
                    ]
                });

                var allIfIds = [];
                taskSearch.run().each(function(result) {
                    var taskId = result.getValue('internalid');

                    // Skip duplicates from multi-select field
                    if (processedTaskIds[taskId]) {
                        // Still collect IF IDs from duplicate rows
                        var ifList = result.getValue('custrecord_wpt_if_list');
                        if (ifList) {
                            var ifArr = Array.isArray(ifList) ? ifList : [ifList];
                            ifArr.forEach(function(ifId) {
                                if (ifId && !ifIds[ifId]) {
                                    ifIds[ifId] = true;
                                    allIfIds.push(ifId);
                                }
                            });
                        }
                        return true;
                    }
                    processedTaskIds[taskId] = true;

                    stats.totalCount++;
                    var status = result.getValue('custrecord_wpt_status');
                    if (status === '3') stats.pickedCount++; // Picked

                    var soId = result.getValue('custrecord_wpt_sales_order');
                    var soTranId = result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'});
                    if (soId && !soIds[soId]) {
                        soIds[soId] = true;
                        stats.soList.push({id: soId, tranid: soTranId || 'SO#' + soId});
                    }

                    // Collect IF IDs
                    var ifList = result.getValue('custrecord_wpt_if_list');
                    if (ifList) {
                        var ifArr = Array.isArray(ifList) ? ifList : [ifList];
                        ifArr.forEach(function(ifId) {
                            if (ifId && !ifIds[ifId]) {
                                ifIds[ifId] = true;
                                allIfIds.push(ifId);
                            }
                        });
                    }

                    return stats.totalCount < 100;
                });

                stats.orderCount = stats.soList.length;

                // Lookup IF tranids - use unique IDs only
                if (allIfIds.length > 0) {
                    var addedIfIds = {};
                    var ifSearch = search.create({
                        type: search.Type.ITEM_FULFILLMENT,
                        filters: [['internalid', 'anyof', allIfIds]],
                        columns: ['internalid', 'tranid']
                    });
                    ifSearch.run().each(function(result) {
                        var ifId = result.getValue('internalid');
                        if (!addedIfIds[ifId]) {
                            addedIfIds[ifId] = true;
                            stats.ifList.push({
                                id: ifId,
                                tranid: result.getValue('tranid')
                            });
                        }
                        return true;
                    });
                }
            } catch(e) {
                log.debug('getBatchTaskStats error', e.message);
            }

            return stats;
        }

        /**
         * Get SO line details for selected lines
         */
        function getSOLineDetails(soIds, lineData, wavedMap) {
            var results = [];
            var lineMap = {};

            // Build map of lineKey -> lineData
            lineData.forEach(function(ld) {
                lineMap[ld.lineKey] = ld;
            });

            // Search SO lines
            var soSearch = search.create({
                type: search.Type.SALES_ORDER,
                filters: [
                    ['internalid', 'anyof', soIds],
                    'AND',
                    ['mainline', 'is', 'F'],
                    'AND',
                    ['taxline', 'is', 'F'],
                    'AND',
                    ['shipping', 'is', 'F'],
                    'AND',
                    ['cogs', 'is', 'F']
                ],
                columns: [
                    'internalid', 'line', 'item', 'entity', 'quantity',
                    'quantitycommitted', 'quantityshiprecv', 'quantitypicked',
                    search.createColumn({name: 'type', join: 'item'}),
                    search.createColumn({name: 'isserialitem', join: 'item'}),
                    search.createColumn({name: 'salesdescription', join: 'item'}),
                    'custcol_emea_estshipdate'
                ]
            });

            soSearch.run().each(function(result) {
                var soId = result.getValue('internalid');
                var lineNum = result.getValue('line');
                var lineKey = soId + '_' + lineNum;

                // Check if this line is selected
                if (!lineMap[lineKey]) return true;

                var committedQty = parseFloat(result.getValue('quantitycommitted')) || 0;
                var orderQty = parseFloat(result.getValue('quantity')) || 0;
                var shippedQty = parseFloat(result.getValue('quantityshiprecv')) || 0;
                var pickedQty = parseFloat(result.getValue('quantitypicked')) || 0;
                var wavedQty = wavedMap[lineKey] || 0;

                var itemType = result.getValue({name: 'type', join: 'item'});
                var isInventoryItem = (itemType === 'InvtPart' || itemType === 'Assembly' || itemType === 'Kit');

                var baseQty = isInventoryItem ? (committedQty + shippedQty - pickedQty) : (orderQty - shippedQty);
                var availableQty = baseQty - wavedQty;

                if (availableQty > 0) {
                    results.push({
                        soId: soId,
                        lineNum: lineNum,
                        lineKey: lineKey,
                        itemId: result.getValue('item'),
                        itemDescription: result.getValue({name: 'salesdescription', join: 'item'}) || '',
                        customerId: result.getValue('entity'),
                        availableQty: availableQty,
                        isSerialized: result.getValue({name: 'isserialitem', join: 'item'}) === true || result.getValue({name: 'isserialitem', join: 'item'}) === 'T',
                        estShipDate: result.getValue('custcol_emea_estshipdate')
                    });
                }

                return true;
            });

            return results;
        }

        /**
         * Get orders grouped from batch pick tasks
         */
        function getOrdersFromBatch(batchId) {
            var orders = {};

            log.debug('getOrdersFromBatch', 'Batch ID: ' + batchId);

            var ptSearch = search.create({
                type: 'customrecord_wms_pick_task',
                filters: [
                    ['custrecord_wpt_batch', 'anyof', batchId],
                    'AND',
                    ['custrecord_wpt_status', 'noneof', ['5']] // Exclude Cancelled tasks
                ],
                columns: [
                    'internalid',
                    'custrecord_wpt_sales_order',
                    'custrecord_wpt_so_line',
                    'custrecord_wpt_item',
                    'custrecord_wpt_item_description',
                    'custrecord_wpt_pick_qty',
                    'custrecord_wpt_picked_qty',
                    'custrecord_wpt_status',
                    'custrecord_wpt_customer',
                    'custrecord_wpt_est_ship_date',
                    'custrecord_wpt_is_serialized',
                    search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'})
                ]
            });

            var seenTaskIds = {};
            ptSearch.run().each(function(result) {
                var taskId = result.getValue('internalid');

                // Skip if we've already processed this task (dedup)
                if (seenTaskIds[taskId]) {
                    log.debug('Duplicate Task Skipped', 'Task ID: ' + taskId);
                    return true;
                }
                seenTaskIds[taskId] = true;

                var soId = result.getValue('custrecord_wpt_sales_order');
                var soNumber = result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'});

                if (!orders[soId]) {
                    orders[soId] = {
                        soId: soId,
                        soNumber: soNumber,
                        customerName: result.getText('custrecord_wpt_customer'),
                        tasks: []
                    };
                }

                orders[soId].tasks.push({
                    taskId: taskId,
                    lineNum: result.getValue('custrecord_wpt_so_line'),
                    itemId: result.getValue('custrecord_wpt_item'),
                    itemName: result.getText('custrecord_wpt_item'),
                    itemDescription: result.getValue('custrecord_wpt_item_description'),
                    pickQty: parseFloat(result.getValue('custrecord_wpt_pick_qty')) || 0,
                    pickedQty: parseFloat(result.getValue('custrecord_wpt_picked_qty')) || 0,
                    status: result.getValue('custrecord_wpt_status'),
                    estShipDate: result.getValue('custrecord_wpt_est_ship_date'),
                    isSerialized: result.getValue('custrecord_wpt_is_serialized')
                });

                return true;
            });

            var totalTasks = 0;
            for (var soId in orders) {
                totalTasks += orders[soId].tasks.length;
            }
            log.debug('getOrdersFromBatch Result', 'Orders: ' + Object.keys(orders).length + ', Total Tasks: ' + totalTasks);

            return orders;
        }

        /**
         * Get released batches for picking
         */
        function getReleasedBatches(locationId) {
            var batches = [];
            var filters = [['custrecord_wpb_status', 'anyof', ['103', '2']]]; // Released or In Progress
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
                    'custrecord_wpb_total_qty'
                ]
            });

            batchSearch.run().each(function(result) {
                batches.push({
                    id: result.id,
                    batchNumber: result.getValue('custrecord_wpb_batch_number'),
                    lineCount: result.getValue('custrecord_wpb_total_lines') || 0,
                    orderCount: Math.ceil((parseFloat(result.getValue('custrecord_wpb_total_lines')) || 0) / 3) // Estimate
                });
                return batches.length < 20;
            });

            return batches;
        }

        /**
         * Get SOs with pick tasks for filter dropdown
         */
        function getSOsWithPickTasks(locationId) {
            var soList = [];
            var soMap = {};

            try {
                var taskSearch = search.create({
                    type: 'customrecord_wms_picktask',
                    filters: [
                        ['custrecord_wpt_location', 'anyof', locationId]
                    ],
                    columns: [
                        search.createColumn({name: 'custrecord_wpt_salesorder', summary: 'GROUP'}),
                        search.createColumn({name: 'tranid', join: 'custrecord_wpt_salesorder', summary: 'GROUP'})
                    ]
                });

                taskSearch.run().each(function(result) {
                    var soId = result.getValue({name: 'custrecord_wpt_salesorder', summary: 'GROUP'});
                    var soNumber = result.getValue({name: 'tranid', join: 'custrecord_wpt_salesorder', summary: 'GROUP'});
                    if (soId && !soMap[soId]) {
                        soMap[soId] = true;
                        soList.push({
                            id: soId,
                            name: soNumber || ('SO #' + soId)
                        });
                    }
                    return true;
                });
            } catch(e) {
                log.error('getSOsWithPickTasks Error', e);
            }

            return soList;
        }

        /**
         * Get Pick Task Report Data
         */
        function getPickTaskReportData(locationId, filterSo, filterStatus) {
            var result = {
                totalTasks: 0,
                completedTasks: 0,
                pendingTasks: 0,
                totalQtyRequired: 0,
                totalQtyPicked: 0,
                soGroups: {}
            };

            try {
                var filters = [
                    ['custrecord_wpt_location', 'anyof', locationId]
                ];

                if (filterSo) {
                    filters.push('AND');
                    filters.push(['custrecord_wpt_salesorder', 'anyof', filterSo]);
                }

                if (filterStatus) {
                    filters.push('AND');
                    filters.push(['custrecord_wpt_status', 'anyof', filterStatus]);
                }

                var taskSearch = search.create({
                    type: 'customrecord_wms_picktask',
                    filters: filters,
                    columns: [
                        'internalid',
                        'custrecord_wpt_salesorder',
                        search.createColumn({name: 'tranid', join: 'custrecord_wpt_salesorder'}),
                        'custrecord_wpt_so_line',
                        'custrecord_wpt_item',
                        search.createColumn({name: 'itemid', join: 'custrecord_wpt_item'}),
                        search.createColumn({name: 'displayname', join: 'custrecord_wpt_item'}),
                        'custrecord_wpt_bin',
                        search.createColumn({name: 'binnumber', join: 'custrecord_wpt_bin'}),
                        'custrecord_wpt_qty',
                        'custrecord_wpt_qty_picked',
                        'custrecord_wpt_status',
                        'custrecord_wpt_if_list'
                    ]
                });

                var processedTaskIds = {};

                taskSearch.run().each(function(taskResult) {
                    var taskId = taskResult.getValue('internalid');

                    // Skip duplicates (can happen with multi-select fields)
                    if (processedTaskIds[taskId]) {
                        return true;
                    }
                    processedTaskIds[taskId] = true;

                    var soId = taskResult.getValue('custrecord_wpt_salesorder');
                    var soNumber = taskResult.getValue({name: 'tranid', join: 'custrecord_wpt_salesorder'});
                    var soLine = taskResult.getValue('custrecord_wpt_so_line') || '-';
                    var itemId = taskResult.getText('custrecord_wpt_item');
                    var itemName = taskResult.getValue({name: 'displayname', join: 'custrecord_wpt_item'}) ||
                                   taskResult.getValue({name: 'itemid', join: 'custrecord_wpt_item'}) || itemId;
                    var binName = taskResult.getValue({name: 'binnumber', join: 'custrecord_wpt_bin'}) ||
                                  taskResult.getText('custrecord_wpt_bin') || '-';
                    var qtyRequired = parseFloat(taskResult.getValue('custrecord_wpt_qty')) || 0;
                    var qtyPicked = parseFloat(taskResult.getValue('custrecord_wpt_qty_picked')) || 0;
                    var status = taskResult.getValue('custrecord_wpt_status');
                    var ifListText = taskResult.getText('custrecord_wpt_if_list') || '';
                    var ifListValue = taskResult.getValue('custrecord_wpt_if_list') || '';

                    // Parse IF info
                    var ifId = '', ifNumber = '';
                    if (ifListValue && ifListText) {
                        // Take first IF if multiple
                        var ifValues = ifListValue.split(',');
                        var ifTexts = ifListText.split(',');
                        ifId = ifValues[0] ? ifValues[0].trim() : '';
                        ifNumber = ifTexts[0] ? ifTexts[0].trim() : '';
                    }

                    // Update totals
                    result.totalTasks++;
                    result.totalQtyRequired += qtyRequired;
                    result.totalQtyPicked += qtyPicked;

                    if (status === '3' || status === '5') {
                        result.completedTasks++;
                    } else {
                        result.pendingTasks++;
                    }

                    // Group by SO
                    if (!result.soGroups[soId]) {
                        result.soGroups[soId] = {
                            soNumber: soNumber || ('SO #' + soId),
                            tasks: []
                        };
                    }

                    result.soGroups[soId].tasks.push({
                        taskId: taskId,
                        soLine: soLine,
                        itemId: itemId,
                        itemName: itemName,
                        binName: binName,
                        qtyRequired: qtyRequired,
                        qtyPicked: qtyPicked,
                        status: status,
                        ifId: ifId,
                        ifNumber: ifNumber
                    });

                    return true;
                });

            } catch(e) {
                log.error('getPickTaskReportData Error', e);
            }

            return result;
        }

        /**
         * Get bins with available qty for an item (search logic only)
         */
        function getBinsForItem(itemId, locationId) {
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

                log.debug('getBinsForItem', 'Found ' + bins.length + ' bins for item ' + itemId + ' at location ' + locationId);
            } catch(e) {
                log.error('getBinsForItem', e.message + ' - ' + e.stack);
            }

            return bins;
        }

        /**
         * Get serial numbers for an item in a bin (search logic only)
         */
        function getSerialsForItem(itemId, binId, locationId) {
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

                log.debug('getSerialsForItem', 'Item: ' + itemId + ', Location: ' + locationId + ', Found: ' + serials.length + ' serials');
            } catch(e) {
                log.error('getSerialsForItem', e);
            }

            return serials;
        }

        /**
         * Validate batch number for scanning
         */
        function validateBatchNumber(batchNumber, locationId) {
            var result = { found: false, batchId: null };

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

                batchSearch.run().each(function(r) {
                    result.found = true;
                    result.batchId = r.id;
                    return false;
                });
            } catch(e) {
                log.error('validateBatchNumber Error', e);
            }

            return result;
        }

        /**
         * Get cartons for a batch
         */
        function getCartonsForBatch(batchId, locationId) {
            var cartons = [];

            try {
                var filters = [['isinactive', 'is', 'F']];

                if (batchId) {
                    filters.push('AND');
                    filters.push(['custrecord_wms_carton_batch', 'anyof', batchId]);
                }

                if (locationId) {
                    filters.push('AND');
                    filters.push(['custrecord_wms_carton_location', 'anyof', locationId]);
                }

                var cartonSearch = search.create({
                    type: 'customrecord_wms_carton',
                    filters: filters,
                    columns: [
                        search.createColumn({name: 'created', sort: search.Sort.DESC}),
                        'name',
                        'custrecord_wms_carton_status',
                        'custrecord_wms_carton_type',
                        'custrecord_wms_carton_batch'
                    ]
                });

                cartonSearch.run().each(function(result) {
                    cartons.push({
                        id: result.id,
                        name: result.getValue('name'),
                        status: result.getValue('custrecord_wms_carton_status'),
                        statusText: result.getText('custrecord_wms_carton_status'),
                        type: result.getText('custrecord_wms_carton_type')
                    });
                    return cartons.length < 50;
                });
            } catch(e) {
                log.error('getCartonsForBatch Error', e);
            }

            return cartons;
        }

        // ==================== DASHBOARD STATS ====================

        function getPickingDashboardStats(locationId) {
            var stats = {
                pendingBatches: 0,
                releasedBatches: 0,
                inProgressTasks: 0,
                completedToday: 0,
                unassignedTasks: 0
            };

            try {
                var batchFilters = [];
                if (locationId) {
                    batchFilters.push(['custrecord_wpb_location', 'anyof', locationId]);
                    batchFilters.push('AND');
                }
                batchFilters.push(['custrecord_wpb_status', 'anyof', ['1', '103']]);

                var batchSearch = search.create({
                    type: 'customrecord_wms_pick_batch',
                    filters: batchFilters,
                    columns: ['custrecord_wpb_status']
                });

                batchSearch.run().each(function(result) {
                    var status = result.getValue('custrecord_wpb_status');
                    if (status == '1') stats.pendingBatches++;
                    if (status == '103') stats.releasedBatches++;
                    return true;
                });

                var taskFilters = [];
                if (locationId) {
                    taskFilters.push(['custrecord_wpt_batch.custrecord_wpb_location', 'anyof', locationId]);
                    taskFilters.push('AND');
                }
                taskFilters.push(['custrecord_wpt_status', 'anyof', ['1', '2', '4']]);

                var taskSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: taskFilters,
                    columns: ['custrecord_wpt_status', 'custrecord_wpt_assignee']
                });

                taskSearch.run().each(function(result) {
                    var status = result.getValue('custrecord_wpt_status');
                    var assignee = result.getValue('custrecord_wpt_assignee');
                    if (status == '2') stats.inProgressTasks++;
                    if (!assignee) stats.unassignedTasks++;
                    return true;
                });

                var today = new Date();
                today.setHours(0, 0, 0, 0);

                var completedFilters = [
                    ['custrecord_wpt_status', 'is', '3'],
                    'AND',
                    ['lastmodified', 'onorafter', format.format({value: today, type: format.Type.DATE})]
                ];

                if (locationId) {
                    completedFilters.push('AND');
                    completedFilters.push(['custrecord_wpt_batch.custrecord_wpb_location', 'anyof', locationId]);
                }

                var completedSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: completedFilters,
                    columns: [search.createColumn({name: 'internalid', summary: 'COUNT'})]
                });

                completedSearch.run().each(function(result) {
                    stats.completedToday = parseInt(result.getValue({name: 'internalid', summary: 'COUNT'})) || 0;
                    return false;
                });
            } catch(e) {
                log.error('Error getting dashboard stats', e);
            }

            return stats;
        }

        function getCustomersForTasks() {
            var customers = [];
            try {
                var custSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: [['custrecord_wpt_status', 'anyof', ['1', '2', '4']]],
                    columns: [
                        search.createColumn({name: 'custrecord_wpt_customer', summary: 'GROUP'}),
                        search.createColumn({name: 'companyname', join: 'custrecord_wpt_customer', summary: 'GROUP'})
                    ]
                });

                custSearch.run().each(function(result) {
                    var custId = result.getValue({name: 'custrecord_wpt_customer', summary: 'GROUP'});
                    var custName = result.getValue({name: 'companyname', join: 'custrecord_wpt_customer', summary: 'GROUP'});
                    if (custId && custName) {
                        customers.push({id: custId, name: custName});
                    }
                    return customers.length < 100;
                });
            } catch(e) {
                log.error('Error getting customers', e);
            }
            return customers;
        }

        function getEmployees() {
            var employees = [];
            try {
                var empSearch = search.create({
                    type: search.Type.EMPLOYEE,
                    filters: [['isinactive', 'is', 'F']],
                    columns: [
                        search.createColumn({name: 'entityid', sort: search.Sort.ASC}),
                        'firstname',
                        'lastname'
                    ]
                });

                empSearch.run().each(function(result) {
                    employees.push({
                        id: result.id,
                        name: result.getValue('entityid')
                    });
                    return employees.length < 200;
                });
            } catch(e) {
                log.error('Error getting employees', e);
            }
            return employees;
        }

        function generateBatchNumber() {
            var now = new Date();
            var dateStr = now.getFullYear().toString() +
                ('0' + (now.getMonth() + 1)).slice(-2) +
                ('0' + now.getDate()).slice(-2);
            var timeStr = ('0' + now.getHours()).slice(-2) +
                ('0' + now.getMinutes()).slice(-2) +
                ('0' + now.getSeconds()).slice(-2);
            return 'BATCH-' + dateStr + '-' + timeStr;
        }

        // ==================== STYLE HELPERS ====================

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

        // ==================== LOCATION/SHIP METHODS ====================

        function getLocations() {
            var locations = [];
            try {
                var locSearch = search.create({
                    type: search.Type.LOCATION,
                    filters: [['isinactive', 'is', 'F']],
                    columns: ['internalid', 'name']
                });
                locSearch.run().each(function(result) {
                    locations.push({
                        id: result.getValue('internalid'),
                        name: result.getValue('name')
                    });
                    return true;
                });
            } catch(e) {
                log.error('Error getting locations', e);
            }
            return locations;
        }

        function getShipMethods() {
            var methods = [];
            try {
                var smSearch = search.create({
                    type: 'shipitem',
                    filters: [['isinactive', 'is', 'F']],
                    columns: ['internalid', 'itemid']
                });
                smSearch.run().each(function(result) {
                    methods.push({
                        id: result.getValue('internalid'),
                        name: result.getValue('itemid')
                    });
                    return true;
                });
            } catch(e) {
                log.error('Error getting ship methods', e);
            }
            return methods;
        }

        // ==================== WAVED/PICKED QUANTITIES ====================

        function getWavedQuantities(locationId) {
            var wavedMap = {};
            try {
                var ptFilters = [
                    ['custrecord_wpt_status', 'noneof', [3, 5]],
                    'AND',
                    ['custrecord_wpt_batch.custrecord_wpb_status', 'noneof', [3, 4]]
                ];

                if (locationId) {
                    ptFilters.push('AND');
                    ptFilters.push(['custrecord_wpt_batch.custrecord_wpb_location', 'anyof', locationId]);
                }

                var ptSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: ptFilters,
                    columns: [
                        'custrecord_wpt_sales_order',
                        'custrecord_wpt_so_line',
                        'custrecord_wpt_pick_qty'
                    ]
                });

                ptSearch.run().each(function(result) {
                    var soId = result.getValue('custrecord_wpt_sales_order');
                    var lineNum = result.getValue('custrecord_wpt_so_line');
                    var pickQty = parseFloat(result.getValue('custrecord_wpt_pick_qty')) || 0;

                    if (pickQty > 0) {
                        var key = soId + '_' + lineNum;
                        wavedMap[key] = (wavedMap[key] || 0) + pickQty;
                    }
                    return true;
                });

                log.debug('Waved Quantities', 'Found ' + Object.keys(wavedMap).length + ' lines with waved qty');
            } catch(e) {
                log.error('Error getting waved quantities', e);
            }
            return wavedMap;
        }

        function getPickedQuantities(locationId) {
            var pickedMap = {};
            try {
                var ptFilters = [
                    ['custrecord_wpt_picked_qty', 'greaterthan', 0]
                ];

                if (locationId) {
                    ptFilters.push('AND');
                    ptFilters.push(['custrecord_wpt_batch.custrecord_wpb_location', 'anyof', locationId]);
                }

                var ptSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: ptFilters,
                    columns: [
                        'custrecord_wpt_sales_order',
                        'custrecord_wpt_so_line',
                        'custrecord_wpt_picked_qty'
                    ]
                });

                ptSearch.run().each(function(result) {
                    var soId = result.getValue('custrecord_wpt_sales_order');
                    var lineNum = result.getValue('custrecord_wpt_so_line');
                    var pickedQty = parseFloat(result.getValue('custrecord_wpt_picked_qty')) || 0;

                    if (pickedQty > 0) {
                        var key = soId + '_' + lineNum;
                        pickedMap[key] = (pickedMap[key] || 0) + pickedQty;
                    }
                    return true;
                });

                log.debug('Picked Quantities', 'Found ' + Object.keys(pickedMap).length + ' lines with picked qty');
            } catch(e) {
                log.error('Error getting picked quantities', e);
            }
            return pickedMap;
        }

        // ==================== CANCEL PICK TASKS ====================

        /**
         * Cancel selected pick tasks
         * @param {Array} taskIds - Array of task internal IDs to cancel
         * @returns {Object} - Result with success count, failed count, and errors
         */
        function cancelPickTasks(taskIds) {
            var result = {
                success: 0,
                failed: 0,
                errors: [],
                cancelledIds: []
            };

            if (!taskIds || taskIds.length === 0) {
                result.errors.push('No task IDs provided');
                return result;
            }

            taskIds.forEach(function(taskId) {
                try {
                    // Load the task to verify it exists and check current status
                    var taskRec = record.load({
                        type: 'customrecord_wms_pick_task',
                        id: taskId
                    });

                    var currentStatus = taskRec.getValue('custrecord_wpt_status');

                    // Don't cancel already picked tasks (status 3) or already cancelled (status 5)
                    if (currentStatus === '3') {
                        result.errors.push('Task ' + taskId + ' already picked - cannot cancel');
                        result.failed++;
                        return;
                    }
                    if (currentStatus === '5') {
                        result.errors.push('Task ' + taskId + ' already cancelled');
                        result.failed++;
                        return;
                    }

                    // Set status to Cancelled (5)
                    record.submitFields({
                        type: 'customrecord_wms_pick_task',
                        id: taskId,
                        values: {
                            custrecord_wpt_status: '5' // Cancelled
                        }
                    });

                    result.success++;
                    result.cancelledIds.push(taskId);
                    log.audit('Pick Task Cancelled', 'Task ID: ' + taskId);

                } catch(e) {
                    result.failed++;
                    result.errors.push('Task ' + taskId + ': ' + e.message);
                    log.error('Cancel Pick Task Error', 'Task ID: ' + taskId + ', Error: ' + e.message);
                }
            });

            return result;
        }

        // ==================== EXPORT ====================

        return {
            // Search/data functions
            getBatchTaskStats: getBatchTaskStats,
            getSOLineDetails: getSOLineDetails,
            getOrdersFromBatch: getOrdersFromBatch,
            getReleasedBatches: getReleasedBatches,
            getSOsWithPickTasks: getSOsWithPickTasks,
            getPickTaskReportData: getPickTaskReportData,
            getBinsForItem: getBinsForItem,
            getSerialsForItem: getSerialsForItem,
            validateBatchNumber: validateBatchNumber,
            getCartonsForBatch: getCartonsForBatch,
            // Dashboard/data functions
            getPickingDashboardStats: getPickingDashboardStats,
            getCustomersForTasks: getCustomersForTasks,
            getEmployees: getEmployees,
            generateBatchNumber: generateBatchNumber,
            // Location/filter functions
            getLocations: getLocations,
            getShipMethods: getShipMethods,
            getWavedQuantities: getWavedQuantities,
            getPickedQuantities: getPickedQuantities,
            // Style functions
            getLandingPageStyles: getLandingPageStyles,
            // Task management functions
            cancelPickTasks: cancelPickTasks
        };
    });
