/**
 * @NApiVersion 2.1
 * @NScriptType MapReduceScript
 * @NModuleScope SameAccount
 */
/**
 * WMS Reverse Pick Map/Reduce Script
 * Handles: Reverse Item Fulfillment, Restore Pick Task Quantities, Email Notifications
 * Script ID: customscript_wms_reverse_pick_mr
 * Deploy ID: customdeploy_wms_reverse_pick_mr
 */
define(['N/search', 'N/record', 'N/runtime', 'N/email', 'N/log'],
    function(search, record, runtime, email, log) {

        /**
         * Get input data - Search for pick tasks associated with the IF
         */
        function getInputData() {
            var scriptObj = runtime.getCurrentScript();
            var ifId = scriptObj.getParameter({name: 'custscript_wrp_if_id'});
            var userId = runtime.getCurrentUser().id;

            log.audit('getInputData', 'IF ID: ' + ifId + ' (type: ' + typeof ifId + '), User: ' + userId);

            if (!ifId) {
                log.error('getInputData', 'No IF ID provided');
                return [];
            }

            // Load IF to get line details
            var ifLines = [];
            try {
                var ifRec = record.load({type: record.Type.ITEM_FULFILLMENT, id: ifId});
                var lineCount = ifRec.getLineCount({sublistId: 'item'});

                for (var i = 0; i < lineCount; i++) {
                    ifLines.push({
                        itemId: ifRec.getSublistValue({sublistId: 'item', fieldId: 'item', line: i}),
                        quantity: parseFloat(ifRec.getSublistValue({sublistId: 'item', fieldId: 'quantity', line: i})) || 0,
                        orderLine: ifRec.getSublistValue({sublistId: 'item', fieldId: 'orderline', line: i})
                    });
                }

                log.audit('IF Lines Loaded', JSON.stringify(ifLines));
            } catch(e) {
                log.error('Error loading IF', e);
                return [];
            }

            // Search for pick tasks that contain this IF in their IF list (multi-select field)
            var pickTasks = [];
            try {
                var taskSearch = search.create({
                    type: 'customrecord_wms_pick_task',
                    filters: [
                        ['custrecord_wpt_if_list', 'anyof', ifId],
                        'AND',
                        ['custrecord_wpt_status', 'anyof', ['3', '4']] // Picked or Partial
                    ],
                    columns: [
                        'internalid',
                        'custrecord_wpt_item',
                        'custrecord_wpt_pick_qty',
                        'custrecord_wpt_picked_qty',
                        'custrecord_wpt_status',
                        'custrecord_wpt_batch',
                        'custrecord_wpt_if_list',
                        'custrecord_wpt_sales_order',
                        'custrecord_wpt_so_line',
                        search.createColumn({name: 'tranid', join: 'custrecord_wpt_sales_order'}),
                        'custrecord_wpt_assignee',
                        search.createColumn({name: 'itemid', join: 'custrecord_wpt_item'}),
                        search.createColumn({name: 'displayname', join: 'custrecord_wpt_item'})
                    ]
                });

                log.audit('Search Filters', 'IF ID: ' + ifId + ', Type: ' + typeof ifId);

                var processedTaskIds = {};
                taskSearch.run().each(function(result) {
                    var taskId = result.getValue('internalid');
                    if (processedTaskIds[taskId]) return true;
                    processedTaskIds[taskId] = true;

                    var itemId = result.getValue('custrecord_wpt_item');
                    var taskIfList = result.getValue('custrecord_wpt_if_list');
                    var taskSoLine = result.getValue('custrecord_wpt_so_line');

                    log.debug('Task Found', 'Task: ' + taskId + ', Item: ' + itemId + ', SO Line: ' + taskSoLine + ', IF List: ' + taskIfList);

                    // Find matching IF line quantity by SO line ID
                    var ifQtyForItem = 0;
                    ifLines.forEach(function(line) {
                        if (String(line.orderLine) === String(taskSoLine)) {
                            ifQtyForItem = line.quantity;
                        }
                    });

                    var itemName = result.getValue({name: 'itemid', join: 'custrecord_wpt_item'}) || '';
                    var itemDisplayName = result.getValue({name: 'displayname', join: 'custrecord_wpt_item'}) || '';

                    pickTasks.push({
                        taskId: taskId,
                        itemId: itemId,
                        itemName: itemName,
                        itemDisplayName: itemDisplayName,
                        pickQty: parseFloat(result.getValue('custrecord_wpt_pick_qty')) || 0,
                        pickedQty: parseFloat(result.getValue('custrecord_wpt_picked_qty')) || 0,
                        status: result.getValue('custrecord_wpt_status'),
                        batchId: result.getValue('custrecord_wpt_batch'),
                        ifList: taskIfList,
                        soTranid: result.getValue({name: 'tranid', join: 'custrecord_wpt_sales_order'}) || '',
                        assignee: result.getText('custrecord_wpt_assignee') || '',
                        ifQtyToReverse: ifQtyForItem,
                        ifId: ifId
                    });

                    return true;
                });

                log.audit('Pick Tasks Found', pickTasks.length);
            } catch(e) {
                log.error('Error searching pick tasks', e);
            }

            return pickTasks;
        }

        /**
         * Map stage - Process each pick task
         */
        function map(context) {
            var taskData = JSON.parse(context.value);
            log.audit('Map Stage', 'Processing Task: ' + taskData.taskId);

            try {
                var taskId = taskData.taskId;
                var pickQty = taskData.pickQty;
                var pickedQty = taskData.pickedQty;
                var ifQtyToReverse = taskData.ifQtyToReverse;
                var batchId = taskData.batchId;
                var ifList = taskData.ifList;
                var ifId = taskData.ifId;

                // Calculate new picked quantity
                var newPickedQty = pickedQty - ifQtyToReverse;
                if (newPickedQty < 0) newPickedQty = 0;

                // Determine new status
                var newStatus;
                if (newPickedQty === 0) {
                    newStatus = '1'; // Pending
                } else if (newPickedQty < pickQty) {
                    newStatus = '4'; // Partial
                } else {
                    newStatus = '3'; // Picked (shouldn't happen in reverse)
                }

                // Remove this IF from the if_list
                var newIfList = '';
                if (ifList) {
                    var ifIds = ifList.split(',');
                    var filteredIds = ifIds.filter(function(id) {
                        return id.trim() !== ifId && id.trim() !== '';
                    });
                    newIfList = filteredIds.join(',');
                }

                // Update pick task
                record.submitFields({
                    type: 'customrecord_wms_pick_task',
                    id: taskId,
                    values: {
                        custrecord_wpt_picked_qty: newPickedQty,
                        custrecord_wpt_status: newStatus,
                        custrecord_wpt_if_list: newIfList
                    }
                });

                log.audit('Pick Task Updated', 'Task: ' + taskId + ', New Picked: ' + newPickedQty + ', New Status: ' + newStatus);

                // Update batch status to In Progress if it was Completed
                if (batchId) {
                    try {
                        var batchLookup = search.lookupFields({
                            type: 'customrecord_wms_pick_batch',
                            id: batchId,
                            columns: ['custrecord_wpb_status']
                        });

                        var batchStatus = batchLookup.custrecord_wpb_status;
                        if (batchStatus && batchStatus[0] && batchStatus[0].value === '3') {
                            // Batch is Completed, change to In Progress
                            record.submitFields({
                                type: 'customrecord_wms_pick_batch',
                                id: batchId,
                                values: {
                                    custrecord_wpb_status: '2' // In Progress
                                }
                            });
                            log.audit('Batch Status Updated', 'Batch: ' + batchId + ' -> In Progress');
                        }
                    } catch(e) {
                        log.error('Error updating batch', e);
                    }
                }

                // Write to reduce for aggregation
                context.write({
                    key: ifId,
                    value: {
                        taskId: taskId,
                        itemId: taskData.itemId,
                        itemName: taskData.itemName || '',
                        itemDisplayName: taskData.itemDisplayName || '',
                        pickQty: pickQty,
                        pickedQtyBefore: pickedQty,
                        reversedQty: ifQtyToReverse,
                        soTranid: taskData.soTranid,
                        assignee: taskData.assignee
                    }
                });

            } catch(e) {
                log.error('Map Error', 'Task: ' + taskData.taskId + ', Error: ' + e.message);
            }
        }

        /**
         * Reduce stage - Delete IF and send notifications
         */
        function reduce(context) {
            var ifId = context.key;
            var values = context.values.map(function(v) { return JSON.parse(v); });

            log.audit('Reduce Stage', 'IF ID: ' + ifId + ', Tasks processed: ' + values.length);

            var userId = runtime.getCurrentUser().id;
            var soTranids = [];
            var assignees = [];
            var totalReversedQty = 0;
            var itemDetails = []; // Collect item details for notification

            values.forEach(function(v) {
                if (v.soTranid && soTranids.indexOf(v.soTranid) === -1) {
                    soTranids.push(v.soTranid);
                }
                if (v.assignee && assignees.indexOf(v.assignee) === -1) {
                    assignees.push(v.assignee);
                }
                totalReversedQty += v.reversedQty || 0;

                // Add item details
                itemDetails.push({
                    itemName: v.itemName || v.itemDisplayName || 'Item ID: ' + v.itemId,
                    pickQty: v.pickQty || 0,
                    pickedQtyBefore: v.pickedQtyBefore || 0,
                    reversedQty: v.reversedQty || 0
                });
            });

            // Get IF details before deletion
            var ifTranid = '';
            var ifCustomer = '';
            var ifSoId = '';
            var binTransferId = null;
            var cartonIds = [];
            try {
                var ifLookup = search.lookupFields({
                    type: search.Type.ITEM_FULFILLMENT,
                    id: ifId,
                    columns: ['tranid', 'entity', 'createdfrom', 'custbody_wms_bin_transfer', 'custbody_pick_carton']
                });
                ifTranid = ifLookup.tranid || '';
                ifCustomer = ifLookup.entity && ifLookup.entity[0] ? ifLookup.entity[0].text : '';
                ifSoId = ifLookup.createdfrom && ifLookup.createdfrom[0] ? ifLookup.createdfrom[0].value : '';
                binTransferId = ifLookup.custbody_wms_bin_transfer && ifLookup.custbody_wms_bin_transfer[0] ? ifLookup.custbody_wms_bin_transfer[0].value : null;
                // Get cartons (multi-select field)
                if (ifLookup.custbody_pick_carton && ifLookup.custbody_pick_carton.length > 0) {
                    cartonIds = ifLookup.custbody_pick_carton.map(function(c) { return c.value; });
                }
            } catch(e) {
                log.error('Error looking up IF', e);
            }

            // Update carton statuses to Available (1)
            if (cartonIds.length > 0) {
                cartonIds.forEach(function(cartonId) {
                    try {
                        record.submitFields({
                            type: 'customrecord_wms_carton',
                            id: cartonId,
                            values: {
                                custrecord_wms_cart_status: '1' // Available
                            }
                        });
                        log.audit('Carton status restored', 'Carton ID: ' + cartonId + ' -> Available');
                    } catch(e) {
                        log.error('Error updating carton status', 'Carton: ' + cartonId + ', Error: ' + e.message);
                    }
                });
            }

            // Delete Bin Transfer first if exists
            if (binTransferId) {
                try {
                    record.delete({
                        type: record.Type.BIN_TRANSFER,
                        id: binTransferId
                    });
                    log.audit('Bin Transfer Deleted', 'BT ID: ' + binTransferId);
                } catch(e) {
                    log.error('Error deleting Bin Transfer', e);
                    // Continue with IF deletion even if BT delete fails
                }
            }

            // Delete the Item Fulfillment
            try {
                record.delete({
                    type: record.Type.ITEM_FULFILLMENT,
                    id: ifId
                });
                log.audit('IF Deleted', ifTranid + ' (ID: ' + ifId + ')');
            } catch(e) {
                log.error('Error deleting IF', e);
                // Continue with notification even if delete fails
            }

            // Send email notification
            try {
                sendReversePickNotification({
                    ifId: ifId,
                    ifTranid: ifTranid,
                    ifCustomer: ifCustomer,
                    soTranids: soTranids,
                    assignees: assignees,
                    tasksCount: values.length,
                    totalReversedQty: totalReversedQty,
                    itemDetails: itemDetails,
                    userId: userId
                });
            } catch(e) {
                log.error('Error sending notification', e);
            }

            // Write summary
            context.write({
                key: 'summary',
                value: {
                    ifId: ifId,
                    ifTranid: ifTranid,
                    tasksProcessed: values.length,
                    success: true
                }
            });
        }

        /**
         * Summary stage
         */
        function summarize(summary) {
            log.audit('Summarize', 'Map/Reduce completed');

            // Log any errors
            summary.mapSummary.errors.iterator().each(function(key, error) {
                log.error('Map Error', 'Key: ' + key + ', Error: ' + error);
                return true;
            });

            summary.reduceSummary.errors.iterator().each(function(key, error) {
                log.error('Reduce Error', 'Key: ' + key + ', Error: ' + error);
                return true;
            });

            // Log statistics
            log.audit('Summary Stats', {
                inputKeyCount: summary.inputSummary.totalInputKeysCount,
                mapKeys: summary.mapSummary.totalKeys,
                reduceKeys: summary.reduceSummary.totalKeys,
                concurrency: summary.reduceSummary.concurrency
            });
        }

        /**
         * Send reverse pick notification email
         */
        function sendReversePickNotification(data) {
            var recipients = [];

            // Get current user's supervisor
            if (data.userId) {
                try {
                    var userLookup = search.lookupFields({
                        type: search.Type.EMPLOYEE,
                        id: data.userId,
                        columns: ['supervisor', 'email']
                    });
                    if (userLookup.supervisor && userLookup.supervisor[0]) {
                        recipients.push(userLookup.supervisor[0].value);
                    }
                } catch(e) {
                    log.debug('Could not get supervisor', e.message);
                }
            }

            // Get sales team - employees with Sales role or specific department
            try {
                var empSearch = search.create({
                    type: search.Type.EMPLOYEE,
                    filters: [
                        ['isinactive', 'is', 'F'],
                        'AND',
                        ['department', 'anyof', ['1', '2', '3']] // Adjust department IDs as needed
                    ],
                    columns: ['internalid', 'email']
                });

                empSearch.run().each(function(result) {
                    var empId = result.getValue('internalid');
                    if (recipients.indexOf(empId) === -1) {
                        recipients.push(empId);
                    }
                    return recipients.length < 10; // Limit to 10 recipients
                });
            } catch(e) {
                log.debug('Could not get sales team', e.message);
            }

            // If no recipients found, send to current user
            if (recipients.length === 0 && data.userId) {
                recipients.push(data.userId);
            }

            if (recipients.length === 0) {
                log.debug('No recipients for notification');
                return;
            }

            // Build email body
            var subject = 'WMS Reverse Pick - IF ' + data.ifTranid + ' Deleted';

            var body = '<html><body style="font-family:Arial,sans-serif;font-size:14px;color:#333;">';
            body += '<div style="max-width:600px;margin:0 auto;padding:20px;">';
            body += '<div style="background:#dc2626;color:#fff;padding:20px;border-radius:8px 8px 0 0;">';
            body += '<h2 style="margin:0;">⚠️ Reverse Pick Notification</h2>';
            body += '</div>';
            body += '<div style="background:#fff;border:1px solid #e5e7eb;border-top:none;padding:20px;border-radius:0 0 8px 8px;">';

            body += '<p>An Item Fulfillment has been reversed via WMS Reverse Pick.</p>';

            body += '<table style="width:100%;border-collapse:collapse;margin:20px 0;">';
            body += '<tr><td style="padding:8px;border-bottom:1px solid #e5e7eb;color:#64748b;">Item Fulfillment:</td>';
            body += '<td style="padding:8px;border-bottom:1px solid #e5e7eb;font-weight:bold;">' + data.ifTranid + '</td></tr>';
            body += '<tr><td style="padding:8px;border-bottom:1px solid #e5e7eb;color:#64748b;">Customer:</td>';
            body += '<td style="padding:8px;border-bottom:1px solid #e5e7eb;">' + data.ifCustomer + '</td></tr>';
            body += '<tr><td style="padding:8px;border-bottom:1px solid #e5e7eb;color:#64748b;">Sales Orders:</td>';
            body += '<td style="padding:8px;border-bottom:1px solid #e5e7eb;">' + data.soTranids.join(', ') + '</td></tr>';
            body += '<tr><td style="padding:8px;border-bottom:1px solid #e5e7eb;color:#64748b;">Pick Tasks Updated:</td>';
            body += '<td style="padding:8px;border-bottom:1px solid #e5e7eb;">' + data.tasksCount + '</td></tr>';
            body += '<tr><td style="padding:8px;border-bottom:1px solid #e5e7eb;color:#64748b;">Total Qty Reversed:</td>';
            body += '<td style="padding:8px;border-bottom:1px solid #e5e7eb;">' + data.totalReversedQty + '</td></tr>';
            body += '<tr><td style="padding:8px;color:#64748b;">Assignees:</td>';
            body += '<td style="padding:8px;">' + (data.assignees.length > 0 ? data.assignees.join(', ') : '-') + '</td></tr>';
            body += '</table>';

            // Item Details Section
            if (data.itemDetails && data.itemDetails.length > 0) {
                body += '<h3 style="margin:20px 0 10px 0;font-size:14px;color:#374151;">Item Details</h3>';
                body += '<table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;">';
                body += '<thead><tr style="background:#f8fafc;">';
                body += '<th style="padding:10px;text-align:left;border-bottom:2px solid #e5e7eb;color:#64748b;font-weight:600;">Item</th>';
                body += '<th style="padding:10px;text-align:center;border-bottom:2px solid #e5e7eb;color:#64748b;font-weight:600;">Pick Qty</th>';
                body += '<th style="padding:10px;text-align:center;border-bottom:2px solid #e5e7eb;color:#64748b;font-weight:600;">Total Picked</th>';
                body += '<th style="padding:10px;text-align:center;border-bottom:2px solid #e5e7eb;color:#64748b;font-weight:600;">Reversed Qty</th>';
                body += '</tr></thead><tbody>';

                data.itemDetails.forEach(function(item) {
                    body += '<tr>';
                    body += '<td style="padding:10px;border-bottom:1px solid #e5e7eb;">' + item.itemName + '</td>';
                    body += '<td style="padding:10px;text-align:center;border-bottom:1px solid #e5e7eb;">' + item.pickQty + '</td>';
                    body += '<td style="padding:10px;text-align:center;border-bottom:1px solid #e5e7eb;">' + item.pickedQtyBefore + '</td>';
                    body += '<td style="padding:10px;text-align:center;border-bottom:1px solid #e5e7eb;color:#dc2626;font-weight:600;">' + item.reversedQty + '</td>';
                    body += '</tr>';
                });

                body += '</tbody></table>';
            }

            body += '<p style="color:#64748b;font-size:12px;margin-top:20px;">This is an automated notification from WMS.</p>';

            body += '</div>';
            body += '</div>';
            body += '</body></html>';

            // Send email
            try {
                email.send({
                    author: data.userId || runtime.getCurrentUser().id,
                    recipients: recipients,
                    subject: subject,
                    body: body
                });
                log.audit('Notification Sent', 'Recipients: ' + recipients.length);
            } catch(e) {
                log.error('Email Send Error', e);
            }
        }

        return {
            getInputData: getInputData,
            map: map,
            reduce: reduce,
            summarize: summarize
        };
    });
