# SANDUTA.ART — Business Rules Register

## 1. Purpose

Record business rules confirmed by the company. This file must describe how the business operates, not merely how the software is implemented.

Each rule should have:
- ID.
- Name.
- Context/owner.
- Description.
- Preconditions.
- Expected outcome.
- Exceptions.
- Approval owner.
- Tests or examples.

## 2. Initial rule areas

### Orders
- Define when an order becomes confirmed.
- Define whether confirmed orders can be edited and how amendments are recorded.
- Define cancellation rules and any financial/stock consequences.
- Define partial fulfillment and delivery.
- Define order numbering and uniqueness.

### Pricing
- Define currencies and exchange-rate policy, if applicable.
- Define VAT/tax treatment.
- Define rounding precision and rounding stage.
- Define margin versus markup terminology.
- Define minimum order values.
- Define discounts and who may approve them.
- Define quote validity and price snapshot timing.
- Define whether manual price overrides are permitted and audited.

### Materials and inventory
- Define stock units and purchasing units.
- Define conversions between sheets, rolls, meters, square meters, kilograms, and other units used.
- Define available/reserved/consumed quantities.
- Define waste, spoilage, offcuts, and reusable remnants.
- Define stocktake and adjustment approval.
- Define whether negative stock is ever allowed.

### Production
- Define production stages and allowed transitions.
- Define machine capacity and scheduling constraints.
- Define setup time and run time.
- Define quality checks and rework.
- Define subcontracted operations.
- Define how actual consumption differs from planned consumption.

### Procurement
- Define supplier selection and approval.
- Define purchase order approval thresholds.
- Define partial receipts and over/under delivery.
- Define supplier price history.
- Define how received materials become available for production.

### Access and audit
- Define roles and permissions.
- Define which actions require approval.
- Define audit retention.
- Define who may view cost, margin, and financial information.

## 3. Rule template

```text
ID: PRICING-001
Name: Confirmed order price snapshot
Context: Orders / Pricing
Status: Draft | Approved | Retired
Rule:
Preconditions:
Expected outcome:
Exceptions:
Approved by:
Examples:
Automated test:
```

## 4. Governance

- Do not silently change an approved business rule.
- Record the change, reason, approver, effective date, and impacted workflows.
- Link implementation and tests to the rule ID where practical.
- When business staff disagree or the rule is unclear, mark it as unresolved rather than inventing behavior.
