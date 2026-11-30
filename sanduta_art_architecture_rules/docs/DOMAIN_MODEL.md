# SANDUTA.ART — Domain Model (Initial)

## 1. Purpose and status

This is an initial domain discovery document, not a final database schema. Names and boundaries must be validated with sales, design, warehouse, production, procurement, and management staff.

Use business language consistently. Do not derive the domain model directly from existing Prisma tables without checking the real business meaning.

## 2. Candidate contexts and concepts

### Customers
- Customer
- Contact
- BillingDetails
- DeliveryAddress

### Catalog / Products
- Product
- ProductConfiguration
- ProductOption
- ProductVariant
- Specification
- FinishingOption

### Materials & Inventory
- Material
- MaterialFormat
- MeasurementUnit
- Warehouse
- StockBalance (derived/current projection)
- InventoryMovement
- MaterialReservation
- StockAdjustment

### Print Methods & Equipment
- PrintMethod
- Machine
- MachineCapability
- ProductionOperation
- PrintConstraint

### Pricing
- PriceList
- PricingRule
- PricingStrategy
- Quote
- QuoteLine
- PriceBreakdown
- PriceSnapshot

### Orders
- Order
- OrderLine
- OrderStatusHistory
- Delivery
- Payment reference (only if payment scope is included)

### Production
- ProductionJob
- ProductionOperation
- JobAssignment
- MaterialConsumption
- QualityCheck
- ProductionStatusHistory

### Procurement
- Supplier
- PurchaseOrder
- PurchaseOrderLine
- GoodsReceipt
- SupplierPrice

## 3. Important modeling guidance

- A Product is a sellable definition; a ProductConfiguration captures a specific customer-requested specification.
- An Order is a commercial commitment; a ProductionJob is an operational work item. Do not assume one order equals one production job.
- A Material is a catalog concept; inventory movements represent changes in stock.
- A stock balance may be maintained as a projection for performance, but movements are the auditable source of change.
- A Quote is a calculated offer; a confirmed Order must preserve the agreed price snapshot.
- A PrintMethod describes a process capability; an actual ProductionOperation records its use in a job.
- Units of measure and conversions must be explicit and validated.

## 4. Relationships to investigate

1. Can one order contain multiple products and configurations?
2. Can one order line be split across multiple production jobs?
3. Can one product require multiple print methods or finishing operations?
4. Can one material be substituted by an equivalent material?
5. Are materials tracked by sheet, roll, length, area, weight, or several units?
6. How are offcuts, waste, spoilage, and reusable leftovers recorded?
7. Can production be outsourced to a subcontractor?
8. Are partial deliveries and partial production completion supported?
9. Are deposits, credit, invoices, and payments in scope?
10. Are multiple warehouses or locations required?

## 5. Aggregate candidates

Aggregate boundaries must be selected according to consistency requirements, not simply table relationships.

Potential candidates:
- Order aggregate: order lifecycle and commercial lines, subject to size and concurrency needs.
- Inventory Movement: immutable stock change record.
- Material Reservation: reservation lifecycle.
- Production Job: job lifecycle and operational progress.
- Purchase Order: supplier commitment and receipt lifecycle.
- Quote: pricing inputs, result, and validity.

Do not make an entire catalog or warehouse one aggregate. Keep aggregate transactions small enough to be practical.

## 6. Domain invariants to define

Examples requiring business confirmation:
- A confirmed order must have a valid customer, specification, currency, and agreed price.
- A confirmed order's price snapshot is immutable; changes require an explicit revision or amendment.
- A reservation cannot exceed available stock unless an approved exception policy exists.
- A material movement must have a reason and source reference.
- A production job cannot be completed while mandatory operations or quality checks remain incomplete.
- A purchase receipt cannot exceed ordered quantity without an explicit over-receipt policy.

## 7. Discovery deliverable

Before finalizing the model, document at least:
- Glossary of business terms.
- Context map and ownership.
- Main order-to-delivery workflow.
- Product configuration examples.
- Pricing examples with real numbers.
- Material and unit conversion examples.
- Production routing examples.
- Exception and cancellation scenarios.
