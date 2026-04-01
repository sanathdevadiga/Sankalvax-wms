/**
 * @NApiVersion 2.1
 * @NScriptType MapReduceScript
 * @NModuleScope SameAccount
 */
/**
 * WMS Picker Assignment Map/Reduce Script
 * Bulk assigns pickers to pick tasks and sends email notifications
 *
 * Script ID: customscript_wms_assign_mr
 * Deploy ID: customdeploy_wms_assign_mr
 */
define(['N/record', 'N/search', 'N/runtime', 'N/cache', 'N/log', 'N/email', 'N/render'],
    function(record, search, runtime, cache, log, email, render) {

        var CACHE_NAME = 'WMS_PICKING_CACHE';

        /**
         * Get input data - retrieve task IDs from cache
         */
        function getInputData() {
            var script = runtime.getCurrentScript();
            var assignDataJson = script.getParameter({name: 'custscript_wms_assign_data'});

            log.audit('M/R GetInputData', 'Data length: ' + (assignDataJson ? assignDataJson.length : 0));

            if (!assignDataJson) {
                log.error('M/R Error', 'No assignment data provided');
                return [];
            }

            try {
                // Parse JSON: [{taskId: 1, assignees: [1,2,3]}, ...]
                var taskAssignments = JSON.parse(assignDataJson);

                log.audit('M/R GetInputData', 'Tasks to process: ' + taskAssignments.length);

                return taskAssignments;

            } catch(e) {
                log.error('M/R GetInputData Error', e);
                return [];
            }
        }

        /**
         * Map - update each task directly (no grouping needed)
         */
        function map(context) {
            try {
                var data = JSON.parse(context.value);
                var taskId = data.taskId;
                var assignees = data.assignees;

                // Update task with assignees
                record.submitFields({
                    type: 'customrecord_wms_pick_task',
                    id: taskId,
                    values: {
                        custrecord_wpt_assignee: assignees
                    }
                });

                log.debug('Task Updated', 'Task: ' + taskId + ', Assignees: ' + assignees.join(','));

                // Get new assignees for email grouping
                assignees.forEach(function(empId) {
                    context.write({
                        key: empId,
                        value: taskId
                    });
                });

            } catch(e) {
                log.error('M/R Map Error', e);
            }
        }

        /**
         * Reduce - send email notifications grouped by employee
         */
        function reduce(context) {
            var employeeId = context.key;
            var taskIds = context.values;

            log.audit('M/R Reduce', 'Employee: ' + employeeId + ', Tasks: ' + taskIds.length);

            var taskDetails = [];

            try {
                // Get task details for email
                taskIds.forEach(function(taskId) {
                    try {
                        var taskData = search.lookupFields({
                            type: 'customrecord_wms_pick_task',
                            id: taskId,
                            columns: [
                                'custrecord_wpt_batch.custrecord_wpb_batch_number',
                                'custrecord_wpt_sales_order',
                                'custrecord_wpt_item',
                                'custrecord_wpt_pick_qty',
                                'custrecord_wpt_picked_qty'
                            ]
                        });

                        var batchNum = '';
                        if (taskData['custrecord_wpt_batch.custrecord_wpb_batch_number']) {
                            batchNum = taskData['custrecord_wpt_batch.custrecord_wpb_batch_number'];
                        }

                        var itemText = '';
                        if (taskData.custrecord_wpt_item && taskData.custrecord_wpt_item.length > 0) {
                            itemText = taskData.custrecord_wpt_item[0].text || '';
                        }

                        var soText = '';
                        if (taskData.custrecord_wpt_sales_order && taskData.custrecord_wpt_sales_order.length > 0) {
                            soText = taskData.custrecord_wpt_sales_order[0].text || '';
                        }

                        var pickQty = taskData.custrecord_wpt_pick_qty || 0;
                        var pickedQty = taskData.custrecord_wpt_picked_qty || 0;
                        var remaining = pickQty - pickedQty;

                        taskDetails.push({
                            taskId: taskId,
                            batchNum: batchNum,
                            soNumber: soText,
                            item: itemText,
                            qty: remaining
                        });

                    } catch(taskError) {
                        log.error('M/R Task Details Error', 'Task: ' + taskId + ', Error: ' + taskError.message);
                    }
                });

                log.audit('M/R Reduce Complete', 'Employee: ' + employeeId + ', Tasks: ' + taskDetails.length);

                // Send email notification to employee
                if (taskDetails.length > 0) {
                    sendAssignmentEmail(employeeId, taskDetails, taskDetails.length);
                }

            } catch(e) {
                log.error('M/R Reduce Error', e);
            }
        }

        /**
         * Summarize - cleanup and logging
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
         * Send email notification to assigned employee
         */
        function sendAssignmentEmail(employeeId, taskDetails, totalTasks) {
            try {
                // Get employee email
                var empData = search.lookupFields({
                    type: search.Type.EMPLOYEE,
                    id: employeeId,
                    columns: ['email', 'firstname', 'lastname', 'entityid']
                });

                var empEmail = empData.email;
                var empName = empData.firstname || empData.entityid || 'Team Member';

                if (!empEmail) {
                    log.warning('No Email', 'Employee ' + employeeId + ' has no email address');
                    return;
                }

                // Build email body
                var subject = 'WMS: ' + totalTasks + ' Pick Task(s) Assigned to You';

                var body = '<html><body style="font-family: Arial, sans-serif; line-height: 1.6;">';
                body += '<div style="max-width: 600px; margin: 0 auto; padding: 20px;">';
                body += '<h2 style="color: #1e40af;">Pick Tasks Assigned</h2>';
                body += '<p>Hi ' + empName + ',</p>';
                body += '<p>You have been assigned <strong>' + totalTasks + ' pick task(s)</strong>. Please review and start picking.</p>';

                // Task summary table
                body += '<table style="width: 100%; border-collapse: collapse; margin: 20px 0;">';
                body += '<thead><tr style="background: #f1f5f9;">';
                body += '<th style="padding: 10px; border: 1px solid #e2e8f0; text-align: left;">Batch</th>';
                body += '<th style="padding: 10px; border: 1px solid #e2e8f0; text-align: left;">SO #</th>';
                body += '<th style="padding: 10px; border: 1px solid #e2e8f0; text-align: left;">Item</th>';
                body += '<th style="padding: 10px; border: 1px solid #e2e8f0; text-align: right;">Qty</th>';
                body += '</tr></thead>';
                body += '<tbody>';

                // Show first 20 tasks max
                var showTasks = taskDetails.slice(0, 20);
                showTasks.forEach(function(task) {
                    body += '<tr>';
                    body += '<td style="padding: 8px; border: 1px solid #e2e8f0;">' + task.batchNum + '</td>';
                    body += '<td style="padding: 8px; border: 1px solid #e2e8f0;">' + task.soNumber + '</td>';
                    body += '<td style="padding: 8px; border: 1px solid #e2e8f0;">' + task.item + '</td>';
                    body += '<td style="padding: 8px; border: 1px solid #e2e8f0; text-align: right;">' + task.qty + '</td>';
                    body += '</tr>';
                });

                if (taskDetails.length > 20) {
                    body += '<tr><td colspan="4" style="padding: 8px; border: 1px solid #e2e8f0; text-align: center; font-style: italic;">... and ' + (taskDetails.length - 20) + ' more tasks</td></tr>';
                }

                body += '</tbody></table>';

                // Calculate totals
                var totalQty = 0;
                taskDetails.forEach(function(t) { totalQty += t.qty; });
                body += '<p><strong>Total Quantity to Pick: ' + totalQty + '</strong></p>';

                body += '<p style="margin-top: 30px;">Thank you,<br>WMS System</p>';
                body += '</div></body></html>';

                // Send email - sender is the user who triggered the M/R (person who assigned)
                email.send({
                    author: runtime.getCurrentUser().id,
                    recipients: employeeId,
                    subject: subject,
                    body: body
                });

                log.audit('Email Sent', 'To: ' + empEmail + ', Tasks: ' + totalTasks);

            } catch(e) {
                log.error('Send Email Error', e);
            }
        }

        return {
            getInputData: getInputData,
            map: map,
            reduce: reduce,
            summarize: summarize
        };
    }
);
