/**
 * @NApiVersion 2.1
 * @NScriptType MapReduceScript
 * @NModuleScope SameAccount
 */
/**
 * WMS Picking Fulfillment Map/Reduce Script
 * Handles: Bin Transfer, Item Fulfillment, Pick Task Updates, Email Notifications
 * Script ID: customscript_wms_picking_fulfillment_mr
 * Deploy ID: customdeploy_wms_picking_fulfillment_mr
 */
define(['N/search', 'N/record', 'N/runtime', 'N/email', 'N/log', 'N/format', 'N/cache'],
    function(search, record, runtime, email, log, format, cache) {

        /**
         * Get input data - receives parameters from suitelet
         */
        function getInputData() {
            var scriptObj = runtime.getCurrentScript();
            var jsonData = scriptObj.getParameter({name: 'custscript_wms_pick_fulfillment_data'});

            log.audit('getInputData', 'Received data: ' + jsonData);

            if (!jsonData) {
                log.error('getInputData', 'No data received');
                return [];
            }

            try {
                var data = JSON.parse(jsonData);
                // Return as array for map stage - each SO gets processed
                return [data];
            } catch(e) {
                log.error('getInputData Parse Error', e);
                return [];
            }
        }

        /**
         * Map stage - Process each fulfillment request
         */
        function map(context) {
            var data = JSON.parse(context.value);
            log.audit('Map Stage', 'Processing SO: ' + data.soId);

            try {
                var result = {
                    success: false,
                    soId: data.soId,
                    batchId: data.batchId,
                    binTransferId: null,
                    ifId: null,
                    errors: []
                };

                // 1. Create Bin Transfer (optional - may be skipped if source = staging)
                try {
                    result.binTransferId = createBinTransfer(data.pickedItems, data.stagingBinId, data.locationId);
                    if (result.binTransferId) {
                        log.audit('Bin Transfer Created', result.binTransferId);
                    } else {
                        log.audit('Bin Transfer Skipped', 'No lines needed transfer');
                    }
                } catch(e) {
                    log.error('Bin Transfer Error', e);
                    result.errors.push('Bin Transfer: ' + e.message);
                    // Continue with IF creation even if bin transfer fails
                }

                // 2. Create Item Fulfillment
                try {
                    result.ifId = createItemFulfillment(data.soId, data.pickedItems, data.stagingBinId, data.locationId, data.cartons);
                    log.audit('Item Fulfillment Created', result.ifId);

                    // 2.1 Link Bin Transfer to Item Fulfillment
                    if (result.ifId && result.binTransferId) {
                        try {
                            record.submitFields({
                                type: record.Type.ITEM_FULFILLMENT,
                                id: result.ifId,
                                values: {
                                    custbody_wms_bin_transfer: result.binTransferId
                                }
                            });
                            log.audit('IF linked to Bin Transfer', 'IF: ' + result.ifId + ', BT: ' + result.binTransferId);
                        } catch(linkErr) {
                            log.error('Link BT to IF Error', linkErr.message);
                            result.errors.push('Link BT: ' + linkErr.message);
                        }
                    }
                } catch(e) {
                    log.error('Item Fulfillment Error', e);
                    result.errors.push('Item Fulfillment: ' + e.message);
                }

                // 2.5 Update carton statuses to Used
                if (result.ifId && data.cartons && data.cartons.length > 0) {
                    try {
                        updateCartonStatuses(data.cartons);
                        log.audit('Carton statuses updated', data.cartons.length + ' cartons');
                    } catch(e) {
                        log.error('Update Carton Status Error', e);
                        result.errors.push('Carton Status: ' + e.message);
                    }
                }

                // 3. Update Pick Task statuses and IF list
                if (result.ifId) {
                    try {
                        updatePickTaskStatuses(data.pickedItems, data.batchId, result.ifId);
                        log.audit('Pick Tasks Updated', 'Batch: ' + data.batchId);
                    } catch(e) {
                        log.error('Update Pick Task Error', e);
                        result.errors.push('Pick Task Update: ' + e.message);
                    }
                }

                // 4. Check and complete batch
                try {
                    checkAndCompleteBatch(data.batchId);
                } catch(e) {
                    log.error('Complete Batch Error', e);
                    result.errors.push('Complete Batch: ' + e.message);
                }
                log.debug("data.pickedItems",data.pickedItems)
                // 5. Send email notifications
                if (result.ifId) {
                    try {
                        sendPickingCompletionNotification(data.pickedItems, data.soId, result.ifId, data.batchId, data.pickerId);
                    } catch(e) {
                        log.error('Email Notification Error', e);
                        result.errors.push('Email: ' + e.message);
                    }
                }

                result.success = result.ifId ? true : false;

                // Store result in cache for suitelet to retrieve
                try {
                    var resultCache = cache.getCache({
                        name: 'WMS_FULFILLMENT_RESULT',
                        scope: cache.Scope.PUBLIC
                    });
                    resultCache.put({
                        key: 'result_' + data.soId,
                        value: JSON.stringify(result),
                        ttl: 3600 // 1 hour
                    });
                    log.debug('Result cached', 'SO: ' + data.soId + ', IF: ' + result.ifId);
                } catch(cacheErr) {
                    log.error('Cache error', cacheErr.message);
                }

                // Write result for reduce stage
                context.write({
                    key: data.soId,
                    value: JSON.stringify(result)
                });

            } catch(e) {
                log.error('Map Stage Error', e);
                context.write({
                    key: data.soId,
                    value: JSON.stringify({
                        success: false,
                        soId: data.soId,
                        error: e.message
                    })
                });
            }
        }

        /**
         * Reduce stage - Aggregate results
         */
        function reduce(context) {
            log.audit('Reduce Stage', 'Key: ' + context.key);

            context.values.forEach(function(value) {
                var result = JSON.parse(value);
                log.audit('Reduce Result', JSON.stringify(result));

                // Store result for summarize
                context.write({
                    key: context.key,
                    value: value
                });
            });
        }

        /**
         * Summarize stage - Log final results
         */
        function summarize(summary) {
            log.audit('Summarize', 'Duration: ' + summary.seconds + ' seconds');
            log.audit('Summarize', 'Usage: ' + summary.usage);
            log.audit('Summarize', 'Concurrency: ' + summary.concurrency);
            log.audit('Summarize', 'Yields: ' + summary.yields);

            // Log any errors
            if (summary.inputSummary.error) {
                log.error('Input Error', summary.inputSummary.error);
            }

            summary.mapSummary.errors.iterator().each(function(key, error) {
                log.error('Map Error', 'Key: ' + key + ', Error: ' + error);
                return true;
            });

            summary.reduceSummary.errors.iterator().each(function(key, error) {
                log.error('Reduce Error', 'Key: ' + key + ', Error: ' + error);
                return true;
            });

            // Log results
            summary.output.iterator().each(function(key, value) {
                log.audit('Final Result', 'SO: ' + key + ', Result: ' + value);
                return true;
            });
        }

        /**
         * Create Bin Transfer from source bins to outbound staging
         * Returns null if no staging bin is provided (skip bin transfer)
         */
        function createBinTransfer(pickedItems, stagingBinId, locationId) {
            // If no staging bin provided, skip bin transfer entirely
            if (!stagingBinId) {
                log.debug('Bin Transfer Skip', 'No staging bin provided - skipping bin transfer');
                return null;
            }

            var stagingBinIdInt = parseInt(stagingBinId, 10);
            if (isNaN(stagingBinIdInt) || stagingBinIdInt <= 0) {
                log.debug('Bin Transfer Skip', 'Invalid staging bin ID: ' + stagingBinId);
                return null;
            }

            var locationIdInt = parseInt(locationId, 10);
            var hasLinesToTransfer = false;

            var binTransfer = record.create({
                type: record.Type.BIN_TRANSFER,
                isDynamic: true
            });

            binTransfer.setValue('location', locationIdInt);
            binTransfer.setValue('memo', 'WMS Picking Transfer');

            pickedItems.forEach(function(item) {
                var itemIdInt = parseInt(item.itemId, 10);

                // Check if serialized item - serials array contains objects with {serial, binId, binName}
                if (item.serials && item.serials.length > 0) {
                    // SERIALIZED ITEM - process each serial separately
                    log.debug("Processing Serialized Item", "Item: " + itemIdInt + ", Serials: " + item.serials.length);

                    binTransfer.selectNewLine({sublistId: 'inventory'});
                    binTransfer.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: itemIdInt});
                    binTransfer.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'quantity', value: item.serials.length});

                    var invDetail = binTransfer.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});

                    item.serials.forEach(function(serialObj) {
                        // serialObj is {serial: "xxx", serialId: "123", binId: "456", binName: "A0101A"}
                        var serialNum = typeof serialObj === 'object' ? serialObj.serial : serialObj;
                        var serialId = typeof serialObj === 'object' ? serialObj.serialId : null;

                        if (!serialId) {
                            log.error("Serial ID not provided", "Serial: " + serialNum + ", Item: " + itemIdInt);
                            return;
                        }

                        log.debug("Adding serial to bin transfer", "Serial: " + serialNum + " (ID: " + serialId + "), To Bin: " + stagingBinIdInt);

                        invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: 1});
                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', value: serialId});
                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'tobinnumber', value: stagingBinIdInt});
                        invDetail.commitLine({sublistId: 'inventoryassignment'});
                    });

                    binTransfer.commitLine({sublistId: 'inventory'});
                    hasLinesToTransfer = true;

                } else {
                    // NON-SERIALIZED ITEM - use bins array or single binId
                    var binsToProcess = item.bins && item.bins.length > 0 ? item.bins : [{id: item.binId, qty: item.qty}];

                    binsToProcess.forEach(function(bin) {
                        var sourceBinId = parseInt(bin.id, 10);
                        var binQty = parseFloat(bin.qty) || item.qty;

                        // Skip if invalid bin or source equals staging
                        if (!sourceBinId || isNaN(sourceBinId)) {
                            log.debug('Bin Transfer Skip', 'Invalid source bin: ' + bin.id);
                            return;
                        }
                        if (sourceBinId === stagingBinIdInt) {
                            log.debug('Bin Transfer Skip', 'Source bin equals staging bin: ' + sourceBinId);
                            return;
                        }

                        log.debug("Bin Transfer Detail", "Item: " + itemIdInt + ", From Bin: " + sourceBinId + ", To Bin: " + stagingBinIdInt + ", Qty: " + binQty);

                        hasLinesToTransfer = true;

                        binTransfer.selectNewLine({sublistId: 'inventory'});
                        binTransfer.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'item', value: itemIdInt});
                        binTransfer.setCurrentSublistValue({sublistId: 'inventory', fieldId: 'quantity', value: binQty});

                        var invDetail = binTransfer.getCurrentSublistSubrecord({sublistId: 'inventory', fieldId: 'inventorydetail'});

                        invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: binQty});
                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: sourceBinId});
                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'tobinnumber', value: stagingBinIdInt});
                        invDetail.commitLine({sublistId: 'inventoryassignment'});

                        binTransfer.commitLine({sublistId: 'inventory'});
                    });
                }
            });

            // Only save if there are lines to transfer
            if (!hasLinesToTransfer) {
                log.debug('Bin Transfer Skip', 'No lines to transfer - all items already in staging');
                return null;
            }

            return binTransfer.save();
        }

        /**
         * Create Item Fulfillment from Sales Order
         * Uses staging bin if provided, otherwise uses source bins directly
         */
        function createItemFulfillment(soId, pickedItems, stagingBinId, locationId, cartons) {
            var soIdInt = parseInt(soId, 10);
            var locationIdInt = parseInt(locationId, 10);
            var stagingBinIdInt = stagingBinId ? parseInt(stagingBinId, 10) : null;
            var useStagingBin = stagingBinIdInt && !isNaN(stagingBinIdInt) && stagingBinIdInt > 0;

            log.debug('createItemFulfillment', 'SO: ' + soIdInt + ', Staging Bin: ' + stagingBinIdInt + ', Use Staging: ' + useStagingBin + ', Location: ' + locationIdInt);

            var itemFulfillment = record.transform({
                fromType: record.Type.SALES_ORDER,
                fromId: soIdInt,
                toType: record.Type.ITEM_FULFILLMENT,
                isDynamic: true
            });

            itemFulfillment.setValue('shipstatus', 'A'); // Shipped
 
            // Set cartons (multi-select field)
            if (cartons && cartons.length > 0) {
                try {
                    var cartonIds = cartons.map(function(c) {
                        return typeof c === 'object' ? (c.id || c.cartonId) : c;
                    }).filter(function(id) { return id; });

                    if (cartonIds.length > 0) {
                        itemFulfillment.setValue({
                            fieldId: 'custbody_pick_carton',
                            value: cartonIds
                        });
                        log.debug('Set cartons on IF', cartonIds);
                    }
                } catch(e) {
                    log.error('Could not set carton field on IF', e.message);
                }
            }

            // Build a map of item -> picked data for quick lookup
            var pickedItemMap = {};
            pickedItems.forEach(function(item) {
                var itemIdStr = String(item.itemId);
                if (!pickedItemMap[itemIdStr]) {
                    pickedItemMap[itemIdStr] = [];
                }
                pickedItemMap[itemIdStr].push(item);
            });

            log.debug('Picked Item Map', JSON.stringify(Object.keys(pickedItemMap)));

            // Process each line
            var lineCount = itemFulfillment.getLineCount({sublistId: 'item'});
            var hasItems = false;

            for (var i = 0; i < lineCount; i++) {
                var lineItemId = itemFulfillment.getSublistValue({sublistId: 'item', fieldId: 'item', line: i});
                var lineItemIdStr = String(lineItemId);

                // Find matching picked items
                var matchingPicked = pickedItemMap[lineItemIdStr];
                log.debug("matchingPicked",matchingPicked)

                if (matchingPicked && matchingPicked.length > 0) {
                    // Use the first matching picked item
                    var pickedItem = matchingPicked.shift();
                    log.debug("pickedItem", JSON.stringify(pickedItem));
                    log.debug("pickedItem.qty", pickedItem.qty);

                    itemFulfillment.selectLine({sublistId: 'item', line: i});
                    itemFulfillment.setCurrentSublistValue({sublistId: 'item', fieldId: 'itemreceive', value: true});
                    itemFulfillment.setCurrentSublistValue({sublistId: 'item', fieldId: 'location', value: locationIdInt});

                    if (pickedItem.serials && pickedItem.serials.length > 0) {
                        // SERIALIZED: Set quantity FIRST, then configure inv detail
                        var serialCount = pickedItem.serials.length;
                        log.debug("Setting quantity for serialized", serialCount);

                        // Set quantity first - this should auto-adjust inv detail line count
                        itemFulfillment.setCurrentSublistValue({sublistId: 'item', fieldId: 'quantity', value: serialCount});

                        try {
                            var invDetail = itemFulfillment.getCurrentSublistSubrecord({sublistId: 'item', fieldId: 'inventorydetail'});
                            var detailLineCount = invDetail.getLineCount({sublistId: 'inventoryassignment'});
                            log.debug("Inv detail line count after qty set", detailLineCount);

                            // Clear all existing lines first
                            for (var k = detailLineCount - 1; k >= 0; k--) {
                                invDetail.removeLine({sublistId: 'inventoryassignment', line: k});
                            }

                            // Add new lines with serial and bin
                            pickedItem.serials.forEach(function(serialObj, idx) {
                                var serialNum = typeof serialObj === 'object' ? serialObj.serial : serialObj;
                                var serialId = typeof serialObj === 'object' ? serialObj.serialId : null;
                                // Use serial's source bin if no staging bin, otherwise use staging bin
                                var binIdForSerial = useStagingBin ? stagingBinIdInt : (typeof serialObj === 'object' ? parseInt(serialObj.binId, 10) : null);

                                if (!serialId) {
                                    log.error("Serial ID not provided for IF", "Serial: " + serialNum);
                                    return;
                                }

                                invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'issueinventorynumber', value: serialId});
                                if (binIdForSerial) {
                                    invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: binIdForSerial});
                                }
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: 1});
                                invDetail.commitLine({sublistId: 'inventoryassignment'});
                                log.debug("Serial added to IF", "Serial: " + serialNum + " (ID: " + serialId + "), Bin: " + binIdForSerial);
                            });
                        } catch(e) {
                            log.error('Serialized inv detail error', e.message);
                        }

                    } else {
                        // NON-SERIALIZED: Set quantity first, then configure inv detail
                        itemFulfillment.setCurrentSublistValue({sublistId: 'item', fieldId: 'quantity', value: pickedItem.qty});

                        try {
                            var invDetail = itemFulfillment.getCurrentSublistSubrecord({sublistId: 'item', fieldId: 'inventorydetail'});
                            var detailLineCount = invDetail.getLineCount({sublistId: 'inventoryassignment'});

                            // Remove all existing lines
                            for (var k = detailLineCount - 1; k >= 0; k--) {
                                invDetail.removeLine({sublistId: 'inventoryassignment', line: k});
                            }

                            if (useStagingBin) {
                                // Use staging bin - single line with total qty
                                invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: stagingBinIdInt});
                                invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: pickedItem.qty});
                                invDetail.commitLine({sublistId: 'inventoryassignment'});
                            } else {
                                // No staging bin - use source bins directly
                                var binsToUse = pickedItem.bins && pickedItem.bins.length > 0 ? pickedItem.bins : [{id: pickedItem.binId, qty: pickedItem.qty}];
                                binsToUse.forEach(function(bin) {
                                    var sourceBinId = parseInt(bin.id, 10);
                                    var binQty = parseFloat(bin.qty) || pickedItem.qty;
                                    if (sourceBinId && !isNaN(sourceBinId)) {
                                        invDetail.selectNewLine({sublistId: 'inventoryassignment'});
                                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'binnumber', value: sourceBinId});
                                        invDetail.setCurrentSublistValue({sublistId: 'inventoryassignment', fieldId: 'quantity', value: binQty});
                                        invDetail.commitLine({sublistId: 'inventoryassignment'});
                                        log.debug("Non-serial bin added to IF", "Bin: " + sourceBinId + ", Qty: " + binQty);
                                    }
                                });
                            }
                        } catch(e) {
                            log.debug('Inventory detail skip', e.message);
                        }
                    }

                    itemFulfillment.commitLine({sublistId: 'item'});
                    hasItems = true;
                } else {
                    // Zero out lines not picked
                    itemFulfillment.selectLine({sublistId: 'item', line: i});
                    itemFulfillment.setCurrentSublistValue({sublistId: 'item', fieldId: 'itemreceive', value: false});
                    itemFulfillment.commitLine({sublistId: 'item'});
                }
            }

            if (!hasItems) {
                throw new Error('No items to fulfill - all lines were zeroed out');
            }

            return itemFulfillment.save();
        }

        /**
         * Update pick task statuses after fulfillment
         */
        function updatePickTaskStatuses(pickedItems, batchId, ifId) {
            pickedItems.forEach(function(item) {
                try {
                    var taskRec = record.load({type: 'customrecord_wms_pick_task', id: item.taskId});
                    var pickQty = parseFloat(taskRec.getValue('custrecord_wpt_pick_qty')) || 0;
                    var currentPickedQty = parseFloat(taskRec.getValue('custrecord_wpt_picked_qty')) || 0;
                    var newPickedQty = currentPickedQty + item.qty;

                    // Determine status
                    var newStatus = newPickedQty >= pickQty ? '3' : '4'; // 3=Picked, 4=Partial

                    // Get existing IF list and append new IF
                    var existingIFList = taskRec.getValue('custrecord_wpt_if_list') || [];
                    if (!Array.isArray(existingIFList)) {
                        existingIFList = existingIFList ? [existingIFList] : [];
                    }
                    if (ifId && existingIFList.indexOf(String(ifId)) === -1) {
                        existingIFList.push(String(ifId));
                    }

                    record.submitFields({
                        type: 'customrecord_wms_pick_task',
                        id: item.taskId,
                        values: {
                            custrecord_wpt_picked_qty: newPickedQty,
                            custrecord_wpt_status: newStatus,
                            custrecord_wpt_if_list: existingIFList
                        }
                    });

                    log.debug('Pick Task Updated', 'Task: ' + item.taskId + ', Status: ' + newStatus + ', IF: ' + ifId);
                } catch(e) {
                    log.error('Update task status error', e);
                }
            });
        }

        /**
         * Check batch status and update accordingly
         * - If all tasks complete/cancelled -> Completed (3)
         * - If any task has IF (picked) but not all complete -> In Progress (2)
         */
        function checkAndCompleteBatch(batchId) {
            try {
                var pendingCount = 0;
                var completedCount = 0;

                var taskSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: [['custrecord_wpt_batch', 'anyof', batchId]],
                    columns: ['internalid', 'custrecord_wpt_status']
                });

                taskSearch.run().each(function(result) {
                    var status = result.getValue('custrecord_wpt_status');
                    if (status === '3' || status === '5') { // Picked or Cancelled
                        completedCount++;
                    } else if (status === '4') { // Partial - some qty picked
                        completedCount++; // Count as progress made
                        pendingCount++;   // But still has pending work
                    } else {
                        pendingCount++;
                    }
                    return true;
                });

                if (pendingCount === 0 && completedCount > 0) {
                    // All tasks complete or cancelled - mark batch as Completed
                    record.submitFields({
                        type: 'customrecord_wms_pick_batch',
                        id: batchId,
                        values: {
                            custrecord_wpb_status: '3', // Completed
                            custrecord_wpb_completed_date: new Date()
                        }
                    });
                    log.audit('Batch completed', batchId);
                } else if (completedCount > 0 && pendingCount > 0) {
                    // Some tasks complete, some pending - mark as In Progress
                    record.submitFields({
                        type: 'customrecord_wms_pick_batch',
                        id: batchId,
                        values: {
                            custrecord_wpb_status: '2' // In Progress
                        }
                    });
                    log.audit('Batch in progress', batchId);
                }
            } catch(e) {
                log.error('checkAndCompleteBatch error', e);
            }
        }

        /**
         * Update carton statuses to Used (2)
         */
        function updateCartonStatuses(cartons) {
            if (!cartons || cartons.length === 0) return;

            cartons.forEach(function(carton) {
                try {
                    var cartonId = typeof carton === 'object' ? (carton.id || carton.cartonId) : carton;
                    if (cartonId) {
                        record.submitFields({
                            type: 'customrecord_wms_carton',
                            id: cartonId,
                            values: {
                                custrecord_wms_cart_status: '2' // Used
                            }
                        });
                        log.debug('Carton status updated to Used', cartonId);
                    }
                } catch(e) {
                    log.error('Update carton status error', 'Carton: ' + JSON.stringify(carton) + ', Error: ' + e.message);
                }
            });
        }

        /**
         * Send email notification when picking is completed
         */
        function sendPickingCompletionNotification(pickedItems, soId, ifId, batchId, pickerId) {
            try {
                // Get SO details
                var soLookup = search.lookupFields({
                    type: search.Type.SALES_ORDER,
                    id: soId,
                    columns: ['tranid', 'entity', 'salesrep']
                });
                var soNumber = soLookup.tranid || '';
                var customerName = soLookup.entity && soLookup.entity.length > 0 ? soLookup.entity[0].text : '';
                var salesRepId = soLookup.salesrep && soLookup.salesrep.length > 0 ? soLookup.salesrep[0].value : null;

                // Get IF number
                var ifLookup = search.lookupFields({
                    type: record.Type.ITEM_FULFILLMENT,
                    id: ifId,
                    columns: ['tranid']
                });
                var ifNumber = ifLookup.tranid || ifId;

                // Get batch number
                var batchLookup = search.lookupFields({
                    type: 'customrecord_wms_pick_batch',
                    id: batchId,
                    columns: ['custrecord_wpb_batch_number']
                });
                var batchNumber = batchLookup.custrecord_wpb_batch_number || batchId;

                // Get picker details and supervisor
                var recipients = [];
                var pickerName = 'Unknown';

                if (pickerId) {
                    try {
                        var empLookup = search.lookupFields({
                            type: search.Type.EMPLOYEE,
                            id: pickerId,
                            columns: ['entityid', 'supervisor']
                        });
                        pickerName = empLookup.entityid || 'Unknown';
                        var supervisorId = empLookup.supervisor && empLookup.supervisor.length > 0 ? empLookup.supervisor[0].value : null;
                        if (supervisorId && recipients.indexOf(supervisorId) === -1) {
                            recipients.push(supervisorId);
                        }
                    } catch(e) {
                        log.debug('Get picker details error', e.message);
                    }
                }

                // Add sales rep to recipients
                if (salesRepId && recipients.indexOf(salesRepId) === -1) {
                    recipients.push(salesRepId);
                }

                // Build item rows for HTML table
                var itemRows = '';
                var totalQty = 0;
                pickedItems.forEach(function(item) {
                    var itemName = item.itemName || item.itemId || 'Item ' + item.itemId;
                    var itemDesc = item.description || '';
                    var qty = parseInt(item.qty) || 0;
                    totalQty += qty;
                    itemRows += '<tr>' +
                        '<td style="padding: 12px; border-bottom: 1px solid #e0e0e0;">' + itemName + '</td>' +
                        '<td style="padding: 12px; border-bottom: 1px solid #e0e0e0;">' + itemDesc + '</td>' +
                        '<td style="padding: 12px; border-bottom: 1px solid #e0e0e0; text-align: center;">' + qty + '</td>' +
                        '</tr>';
                });

                // Build email content
                var subject = 'Pick Task Completed - SO# ' + soNumber + ' (IF# ' + ifNumber + ')';

                var body = '<!DOCTYPE html>' +
                    '<html><head><meta charset="utf-8"></head><body style="margin: 0; padding: 0; font-family: Arial, sans-serif; background-color: #f5f5f5;">' +
                    '<table width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff;">' +

                    // Header
                    '<tr><td style="background-color: #4CAF50; padding: 20px; text-align: center;">' +
                    '<h1 style="color: #ffffff; margin: 0; font-size: 24px;">✓ Pick Task Completed</h1>' +
                    '</td></tr>' +

                    // Order Details Card
                    '<tr><td style="padding: 20px;">' +
                    '<table width="100%" style="background-color: #f9f9f9; border-radius: 8px; padding: 15px;" cellpadding="8">' +
                    '<tr><td style="color: #666; width: 140px;"><strong>Sales Order:</strong></td><td style="color: #333;">' + soNumber + '</td></tr>' +
                    '<tr><td style="color: #666;"><strong>Customer:</strong></td><td style="color: #333;">' + customerName + '</td></tr>' +
                    '<tr><td style="color: #666;"><strong>Item Fulfillment:</strong></td><td style="color: #333;">' + ifNumber + '</td></tr>' +
                    '<tr><td style="color: #666;"><strong>Batch:</strong></td><td style="color: #333;">' + batchNumber + '</td></tr>' +
                    '</table>' +
                    '</td></tr>' +

                    // Items Table
                    '<tr><td style="padding: 0 20px;">' +
                    '<h3 style="color: #333; margin-bottom: 10px;">Items Picked</h3>' +
                    '<table width="100%" cellpadding="0" cellspacing="0" style="border: 1px solid #e0e0e0; border-radius: 4px;">' +
                    '<tr style="background-color: #4CAF50; color: #ffffff;">' +
                    '<th style="padding: 12px; text-align: left;">Item</th>' +
                    '<th style="padding: 12px; text-align: left;">Description</th>' +
                    '<th style="padding: 12px; text-align: center;">Qty</th>' +
                    '</tr>' +
                    itemRows +
                    '<tr style="background-color: #f0f0f0; font-weight: bold;">' +
                    '<td colspan="2" style="padding: 12px; text-align: right;">Total Quantity:</td>' +
                    '<td style="padding: 12px; text-align: center;">' + totalQty + '</td>' +
                    '</tr>' +
                    '</table>' +
                    '</td></tr>' +

                    // Footer
                    '<tr><td style="padding: 20px; border-top: 1px solid #e0e0e0; margin-top: 20px;">' +
                    '<p style="color: #666; margin: 5px 0;"><strong>Picked by:</strong> ' + pickerName + '</p>' +
                    '<p style="color: #666; margin: 5px 0;"><strong>Date/Time:</strong> ' + new Date().toLocaleString() + '</p>' +
                    '</td></tr>' +

                    // Footer Note
                    '<tr><td style="background-color: #f5f5f5; padding: 15px; text-align: center;">' +
                    '<p style="color: #999; margin: 0; font-size: 12px;">This is an automated notification from WMS Picking System</p>' +
                    '</td></tr>' +

                    '</table></body></html>';

                // Send single email to all recipients
                var authorId = pickerId || runtime.getCurrentUser().id;

                if (recipients.length > 0) {
                    try {
                        email.send({
                            author: authorId,
                            recipients: recipients,
                            subject: subject,
                            body: body,
                            relatedRecords: {
                                transactionId: ifId
                            }
                        });
                        log.audit('Picking notification sent', 'Recipients: ' + recipients.join(', '));
                    } catch(e) {
                        log.error('Send email error', e.message);
                    }
                } else {
                    log.debug('No recipients for picking notification', 'SO: ' + soId);
                }

            } catch(e) {
                log.error('sendPickingCompletionNotification Error', e);
            }
        }

        return {
            getInputData: getInputData,
            map: map,
            reduce: reduce,
            summarize: summarize
        };
    });
