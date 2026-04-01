/**
 * @NApiVersion 2.1
 * @NScriptType MapReduceScript
 * @NModuleScope SameAccount
 */
/**
 * WMS Wave Creation Map/Reduce Script
 * Creates pick tasks for large waves (150+ lines)
 *
 * Script ID: customscript_wms_wave_mr
 * Deploy ID: customdeploy_wms_wave_mr
 */
define(['N/record', 'N/search', 'N/runtime', 'N/cache', 'N/log'],
    function(record, search, runtime, cache, log) {

        var CACHE_NAME = 'WMS_PICKING_CACHE';

        /**
         * Get input data - retrieve line data from cache
         */
        function getInputData() {
            var batchId = runtime.getCurrentScript().getParameter({name: 'custscript_wms_wave_batch_id'});
            log.audit('M/R GetInputData', 'Batch ID: ' + batchId);

            if (!batchId) {
                log.error('M/R Error', 'No batch ID provided');
                return [];
            }

            try {
                // Get wave data from cache
                var pickingCache = cache.getCache({name: CACHE_NAME, scope: cache.Scope.PRIVATE});
                var waveDataStr = pickingCache.get({key: 'wave_data_' + batchId});

                if (!waveDataStr) {
                    log.error('M/R Error', 'No wave data found in cache for batch: ' + batchId);
                    return [];
                }

                var waveData = JSON.parse(waveDataStr);
                var lines = waveData.lines || [];

                log.audit('M/R GetInputData', 'Found ' + lines.length + ' lines to process');

                // Get SO IDs for detail lookup
                var soIds = [];
                lines.forEach(function(line) {
                    if (soIds.indexOf(line.soId) === -1) soIds.push(line.soId);
                });

                // Get waved quantities
                var wavedMap = getWavedQuantities(waveData.locationId, batchId);

                // Get SO line details
                var lineDetails = getSOLineDetails(soIds, lines, wavedMap);

                // Return data with batch ID included
                return lineDetails.map(function(ld) {
                    ld.batchId = batchId;
                    return ld;
                });

            } catch(e) {
                log.error('M/R GetInputData Error', e);
                return [];
            }
        }

        /**
         * Map - process each line
         */
        function map(context) {
            try {
                var lineData = JSON.parse(context.value);

                // Write to reduce with batch ID as key (to group all lines)
                context.write({
                    key: lineData.batchId,
                    value: lineData
                });

            } catch(e) {
                log.error('M/R Map Error', e);
            }
        }

        /**
         * Reduce - create pick tasks for batch
         */
        function reduce(context) {
            var batchId = context.key;
            var lines = context.values.map(function(v) { return JSON.parse(v); });

            log.audit('M/R Reduce', 'Batch: ' + batchId + ', Lines: ' + lines.length);

            var totalQty = 0;
            var created = 0;

            try {
                // Create pick tasks individually (since we're in M/R, governance is less of an issue)
                lines.forEach(function(line) {
                    if (line.availableQty <= 0) return;

                    try {
                        var pickTask = record.create({type: 'customrecord_wms_pick_task'});
                        pickTask.setValue({fieldId: 'custrecord_wpt_batch', value: batchId});
                        pickTask.setValue({fieldId: 'custrecord_wpt_sales_order', value: line.soId});
                        pickTask.setValue({fieldId: 'custrecord_wpt_so_line', value: line.lineNum});
                        pickTask.setValue({fieldId: 'custrecord_wpt_item', value: line.itemId});
                        pickTask.setValue({fieldId: 'custrecord_wpt_item_description', value: line.itemDescription || ''});
                        pickTask.setValue({fieldId: 'custrecord_wpt_pick_qty', value: line.availableQty});
                        pickTask.setValue({fieldId: 'custrecord_wpt_picked_qty', value: 0});
                        pickTask.setValue({fieldId: 'custrecord_wpt_status', value: '1'}); // Pending
                        pickTask.setValue({fieldId: 'custrecord_wpt_customer', value: line.customerId});
                        if (line.estShipDate) {
                            pickTask.setValue({fieldId: 'custrecord_wpt_est_ship_date', value: new Date(line.estShipDate)});
                        }
                        pickTask.setValue({fieldId: 'custrecord_wpt_is_serialized', value: line.isSerialized});
                        pickTask.setValue({fieldId: 'custrecord_wpt_process_ts', value: new Date()});
                        pickTask.save();

                        totalQty += line.availableQty;
                        created++;

                    } catch(lineError) {
                        log.error('M/R Create Task Error', 'Line: ' + line.lineKey + ', Error: ' + lineError.message);
                    }
                });

                // Update batch with totals and set status to Pending
                record.submitFields({
                    type: 'customrecord_wms_pick_batch',
                    id: batchId,
                    values: {
                        custrecord_wpb_status: '1', // Pending (ready for picking)
                        custrecord_wpb_total_lines: created,
                        custrecord_wpb_total_qty: totalQty
                    }
                });

                log.audit('M/R Reduce Complete', 'Batch: ' + batchId + ', Created: ' + created + ', Total Qty: ' + totalQty);

            } catch(e) {
                log.error('M/R Reduce Error', e);

                // Mark batch as failed
                try {
                    record.submitFields({
                        type: 'customrecord_wms_pick_batch',
                        id: batchId,
                        values: {
                            custrecord_wpb_status: '4' // Cancelled/Failed
                        }
                    });
                } catch(e2) {
                    log.error('M/R Status Update Error', e2);
                }
            }
        }

        /**
         * Summarize - cleanup
         */
        function summarize(summary) {
            log.audit('M/R Summary', 'Duration: ' + summary.seconds + 's, Usage: ' + summary.usage + ', Yields: ' + summary.yields);

            // Log any errors
            summary.mapSummary.errors.iterator().each(function(key, error) {
                log.error('M/R Map Error', key + ': ' + error);
                return true;
            });

            summary.reduceSummary.errors.iterator().each(function(key, error) {
                log.error('M/R Reduce Error', key + ': ' + error);
                return true;
            });
        }

        /**
         * Get waved quantities from Pick Tasks (excluding current batch being created)
         */
        function getWavedQuantities(locationId, excludeBatchId) {
            var wavedMap = {};
            try {
                var ptFilters = [
                    ['custrecord_wpt_status', 'noneof', [3, 5]], // Exclude Completed (3) and Cancelled (5)
                    'AND',
                    ['custrecord_wpt_batch.custrecord_wpb_status', 'noneof', [3, 4]] // Batch not Completed/Cancelled
                ];

                if (excludeBatchId) {
                    ptFilters.push('AND');
                    ptFilters.push(['custrecord_wpt_batch', 'noneof', excludeBatchId]);
                }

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

                    // Full pick_qty is waved until batch is completed/shipped
                    if (pickQty > 0) {
                        var key = soId + '_' + lineNum;
                        wavedMap[key] = (wavedMap[key] || 0) + pickQty;
                    }
                    return true;
                });

            } catch(e) {
                log.error('M/R Get Waved Quantities Error', e);
            }
            return wavedMap;
        }

        /**
         * Get SO line details for selected lines
         */
        function getSOLineDetails(soIds, lineData, wavedMap) {
            var results = [];
            var lineMap = {};

            lineData.forEach(function(ld) {
                lineMap[ld.lineKey] = ld;
            });

            if (soIds.length === 0) return results;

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

        return {
            getInputData: getInputData,
            map: map,
            reduce: reduce,
            summarize: summarize
        };
    }
);
