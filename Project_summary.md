# NetSuite WMS Suitelet - Project Summary

## Overview
A NetSuite Warehouse Management System (WMS) Suitelet with three main modules:
1. **Receiving** - Receive items from Purchase Orders into receiving bins
2. **Quality Control (QC)** - Inspect received items (Visual, Packaging, Label, Quantity checks)
3. **Bin Put-Away** - Transfer passed items from receiving bins to storage bins

## Main File
`/src/FileCabinet/SuiteScripts/WMS/wms_suitelet.js`

---

## Issues Fixed & Features Implemented

### 1. Index Mismatch Fix (Receiving Module)
**Problem:** "Please select at least one item" error when receiving items.

**Cause:** Form used PO line indices but `processReceiving` iterated over IR lines with different indices.

**Solution:** Built `itemToFormLines` mapping to correctly match items between PO form and Item Receipt.

---

### 2. N/A Counts as Pass (QC Module)
**Problem:** N/A results were being counted as failures in QC totals.

**Solution:** Updated `saveQCLineRecord` function:
```javascript
var anyFail = data.visual_result === '2' || data.packaging_result === '2' ||
              data.label_result === '2' || data.qty_result === '2';
var allCompleted = (data.visual_result === '1' || data.visual_result === '3') &&
                   (data.packaging_result === '1' || data.packaging_result === '3') &&
                   (data.label_result === '1' || data.label_result === '3') &&
                   (data.qty_result === '1' || data.qty_result === '3');
// Result: Pass='1', Fail='2', N/A='3'
qcLine.setValue({fieldId: 'custrecord_qcl_line_result', value: anyFail ? '2' : (allCompleted ? '1' : '3')});
```

---

### 3. Quick Pass All Button (QC Module)
**Feature:** Added "Review All as Pass" quick action button to mark all QC lines as Pass with one click.

**Functions Added:**
- `startQualityCheck` - Shows options page (Quick Pass or Detailed Review)
- `quickPassAllLines` - Marks all lines as Pass using `record.submitFields`

---

### 4. Bin Put-Away Module (Complete Rewrite)
**Feature:** Transfer passed items from receiving bins to storage bins.

**UI Features:**
- "Same bin for all items" checkbox
- Scannable bin inputs with dropdown fallback
- Bulk submit capability
- Storage bin selection for each item

**Key Functions:**
- `renderBinPutaway` - Displays put-away UI with bin selection
- `processBulkPutaway` - Creates Bin Transfer records

---

### 5. Bin Transfer Creation
**Feature:** Create NetSuite Bin Transfer records to move inventory from receiving bins to storage bins.

**Key Logic:**
```javascript
// For SERIALIZED items - set serial number first (auto-populates from bin)
invDetail.setCurrentSublistValue({
    sublistId: 'inventoryassignment',
    fieldId: 'issueinventorynumber',
    value: serialId
});
invDetail.setCurrentSublistValue({
    sublistId: 'inventoryassignment',
    fieldId: 'tobinnumber',
    value: toBin
});

// For NON-SERIALIZED items - set binnumber directly
invDetail.setCurrentSublistValue({
    sublistId: 'inventoryassignment',
    fieldId: 'binnumber',
    value: fromBin
});
invDetail.setCurrentSublistValue({
    sublistId: 'inventoryassignment',
    fieldId: 'tobinnumber',
    value: toBin
});
```

**Important Discovery:** Serialized and non-serialized items should NOT be mixed in the same Bin Transfer record - causes "Invalid Field Value" errors.

---

### 6. QC Line Bin Transfer Tracking
**Feature:** Track which QC lines have completed bin transfer.

**Field:** `custrecord_bin_tranfer` (checkbox on QC Line custom record)

**Implementation:**
- After successful bin transfer, update QC line: `custrecord_bin_tranfer = true`
- Filter put-away list to only show lines where `custrecord_bin_tranfer = F`

**Search Filter Added:**
```javascript
filters: [
    ['custrecord_qcl_parent', 'anyof', qcId],
    'AND',
    ['custrecord_qcl_line_result', 'anyof', '1'], // Pass
    'AND',
    ['custrecord_bin_tranfer', 'is', 'F'] // Not yet transferred
]
```

---

### 7. Governance Optimization
**Problem:** Processing 100+ lines would exceed Suitelet governance limit (1000 units).

**Solutions Implemented:**
- Create ONE Bin Transfer with multiple inventory lines (vs one per item)
- Batch QC line updates with governance monitoring
- Auto-continue if governance runs low

```javascript
var remainingGov = runtime.getCurrentScript().getRemainingUsage();
if (remainingGov < 100) {
    // Break and redirect to continue processing
}
```

---

### 8. Serial Number Handling
**Problem:** "Invalid Field Value" error when setting `binnumber` for bin transfer.

**Root Cause:** For serialized items, must set serial number (`issueinventorynumber`) first - this auto-populates the from bin.

**Solution:**
1. Extract serial numbers from Item Receipt's inventory detail
2. Look up `inventorynumber` record to get internal ID
3. Set `issueinventorynumber` with internal ID (not text)
4. Then set `tobinnumber` for destination

**Key Fields from Item Receipt:**
```javascript
// Get serial ID and text from IR inventory detail
var serialId = invDetail.getSublistValue({
    sublistId: 'inventoryassignment',
    fieldId: 'issueinventorynumber',
    line: ai
});
var serialText = invDetail.getSublistText({
    sublistId: 'inventoryassignment',
    fieldId: 'receiptinventorynumber',
    line: ai
});
```

---

## Custom Records Used

### QC Header (`customrecord_qc_header`)
- `custrecord_qch_item_receipt` - Link to Item Receipt

### QC Line (`customrecord_qc_line`)
- `custrecord_qcl_parent` - Link to QC Header
- `custrecord_qcl_item` - Item
- `custrecord_qcl_quantity` - Quantity
- `custrecord_qcl_line_number` - Line number
- `custrecord_qcl_visual_result` - Visual inspection result (1=Pass, 2=Fail, 3=N/A)
- `custrecord_qcl_packaging_result` - Packaging inspection result
- `custrecord_qcl_label_result` - Label inspection result
- `custrecord_qcl_qty_result` - Quantity inspection result
- `custrecord_qcl_line_result` - Overall line result
- `custrecord_bin_tranfer` - Checkbox: Bin transfer completed

---

## Fields That DON'T Exist (Removed References)
- `custrecord_qcl_putaway_status` - Does not exist
- `custrecord_qcl_storage_bin` - Does not exist
- `custrecord_qcl_receive_bin` - Does not exist

---

## Bin Types
- Type 1: Receiving bins
- Type 3: Storage bins

---

### 9. Scanner-Based Bin Put-Away Workflow (NEW)
**Feature:** Complete redesign of Bin Put-Away module with scanner-based workflow.

**Workflow for Serialized Items:**
1. Scan Item Name → Auto-selects item, shows pending serials
2. Scan Serial Number → Selects serial for transfer
3. Scan Storage Bin → Assigns destination bin
4. Repeat until all serials done

**Workflow for Regular Items:**
1. Scan Item Name → Auto-selects item, shows from bins
2. Select From Bin → Shows available quantity
3. Enter Quantity (max = bin quantity)
4. Scan Storage Bin → Assigns destination bin

**Key Functions:**
- `getPendingPutawayItems(irId, qcId)` - Returns `{lines: [], locationId}`
  - Each line: `{qcLineId, lineNum, itemId, itemText, isSerialized, qty, serials:[], fromBins:[], hasPendingTransfer, noBinAssigned}`
  - Compares IR inventory with existing Bin Transfers to calculate remaining qty
  - Tracks `transferredSerials` and `transferredQtyByItemBin` from `custbody_bin_transfer_list`
  - Filters out already-transferred serials and calculates `availableQty = receivedQty - transferredQty`
- `renderBinPutaway(response, qcId)` - Multi-page wizard UI
  - Stats bar showing: Pending lines, Transferred lines, No Bin lines, Total remaining items
  - Page: main (QC line list with status indicators)
  - Page: item (serial list or bin list)
  - Page: serial_bin (storage bin for serial)
  - Page: regular (qty + storage bin)
- `processPutawayScanner(request, response)` - Creates Bin Transfer records
  - Separates serialized and regular items (max 2 bin transfers per submission)
  - Uses `record.load/setValue/save` for reliable multiselect field update
  - Updates IR `custbody_bin_transfer_list` with all bin transfer IDs (accumulated)

**Bin Transfer Tracking Flow:**
1. User creates bin transfer → `processPutawayScanner` saves BT record
2. BT ID added to IR's `custbody_bin_transfer_list` (multiselect, accumulates all BTs)
3. Next page load → `getPendingPutawayItems` loads all linked bin transfers
4. Compares IR inventory detail with BT inventory detail
5. Shows only remaining (non-transferred) items/serials

**New Custom Fields Required:**
- `custrecord_is_serial` (Checkbox on QC Line) - Marks item as serialized
- `custbody_bin_transfer_list` (Multiselect on Item Receipt) - Links to all Bin Transfers created for this IR

**Validation:**
- Serial numbers validated against IR inventory detail
- Quantity cannot exceed available bin quantity
- Duplicate serials prevented in same transfer
- Invalid bins show error message
- Already-transferred serials filtered out automatically

---

## Known Issues / Considerations

1. **Mixed Item Types:** Cannot combine serialized and non-serialized items in same Bin Transfer - must create separate transfers

2. **Bin Validation:** Bins must belong to the same location as the Bin Transfer record

3. **Serial Number Lookup:** Must use internal ID of `inventorynumber` record, not text value

4. **Governance:** For large batches (100+ items), processing is batched automatically

---

## Testing Notes

- For testing API, run: `python3 SankalvaX-Platform/tests/api/test_login.py` to get token
- Database access: Use `.env` credentials with mysql command
- Restart server: `systemctl restart sankalvax-platform`

---

## Last Updated
February 18, 2026
