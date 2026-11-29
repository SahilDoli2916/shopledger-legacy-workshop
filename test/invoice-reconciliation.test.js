'use strict';

var assert = require('node:assert/strict');
var test = require('node:test');

var invoice = require('../lib/invoice');
var orders = require('../lib/orders');
var pricing = require('../lib/pricing');
var reports = require('../lib/reports');

function placeInMemoryOrder(items, coupon) {
  var totals = pricing.computeTotals(items, coupon);
  var db = {
    nextOrderId: 1,
    orders: []
  };

  var order = orders.add(db, {
    date: '2026-11-29',
    customer: 'Test customer',
    paymentMode: 'cash',
    items: items,
    coupon: coupon,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  });

  return {
    order: order,
    checkout: totals
  };
}

test('invoice matches the HSN GST and total billed at checkout', function () {
  var placed = placeInMemoryOrder([
    {
      id: 3,
      sku: 'DAL-1',
      name: 'Toor dal',
      hsn: '0713',
      price: 1000,
      qty: 1
    }
  ], '');

  var figures = invoice.computeInvoiceFigures(placed.order);
  assert.equal(figures.rows[0].gstPercent, placed.checkout.lines[0].gstPercent);
  assert.equal(figures.rows[0].lineTax, placed.checkout.lines[0].tax);
  assert.equal(figures.tax, placed.checkout.tax);
  assert.equal(figures.cgst, placed.checkout.cgst);
  assert.equal(figures.sgst, placed.checkout.sgst);
  assert.equal(figures.total, placed.checkout.total);
  assert.equal(placed.order.items[0].gstRate, undefined);

  var html = invoice.render(placed.order);
  assert.match(html, /5%/);
  assert.match(html, /Invoice Total<\/td><td class="r">[^<]*1050\.00/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);

  var reconciliation = reports.getGstReconciliation({ orders: [placed.order] });
  assert.equal(reconciliation.mismatchCount, 0);
  assert.equal(reconciliation.rows[0].ledgerTax, 50);
  assert.equal(reconciliation.rows[0].invoiceTax, 50);
  assert.equal(reconciliation.rows[0].ledgerTotal, 1050);
  assert.equal(reconciliation.rows[0].invoiceTotal, 1050);
  assert.equal(reconciliation.rows[0].delta, 0);
  assert.equal(reconciliation.rows[0].matched, true);
});

test('invoice applies checkout coupon cap before GST', function () {
  var placed = placeInMemoryOrder([
    {
      id: 2,
      sku: 'RICE-BULK',
      name: 'Bulk rice',
      hsn: '1006',
      price: 3000,
      qty: 1
    }
  ], 'SAVE10');

  assert.equal(placed.checkout.subtotal, 3000);
  assert.equal(placed.checkout.discount, 150);
  assert.equal(placed.checkout.tax, 142.5);
  assert.equal(placed.checkout.total, 2992.5);

  var figures = invoice.computeInvoiceFigures(placed.order);
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.rows[0].lineTax, 142.5);
  assert.equal(figures.tax, placed.checkout.tax);
  assert.equal(figures.discount, placed.checkout.discount);
  assert.equal(figures.total, placed.checkout.total);

  var reconciliation = reports.getGstReconciliation({ orders: [placed.order] });
  assert.equal(reconciliation.mismatchCount, 0);
  assert.equal(reconciliation.rows[0].ledgerDiscount, 150);
  assert.equal(reconciliation.rows[0].invoiceDiscount, 150);
  assert.equal(reconciliation.rows[0].delta, 0);
});
