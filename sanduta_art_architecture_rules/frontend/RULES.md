# Frontend Rules — SANDUTA.ART

**Stack:** Next.js, React, TypeScript, Tailwind CSS
**Architecture:** Feature-first modular frontend
**Backend:** Independent REST API

## 1. Responsibilities

The frontend is responsible for presentation and user interaction:
- Pages, layouts, navigation, and responsive UI.
- Forms and client-side interaction.
- Displaying backend data.
- Calling backend APIs.
- Managing temporary UI state.
- Providing immediate user feedback.

The backend remains the source of truth for business rules, permissions, pricing, inventory, and workflow transitions.

## 2. Project structure

```text
frontend/
├── src/
│   ├── app/                 # Next.js routes and layouts
│   ├── features/
│   │   ├── orders/
│   │   ├── products/
│   │   ├── materials/
│   │   ├── production/
│   │   └── procurement/
│   ├── components/
│   │   ├── ui/
│   │   └── layout/
│   ├── lib/
│   ├── api/                 # generated client / API setup
│   ├── hooks/
│   ├── stores/
│   └── styles/
└── package.json
```

Keep route files thin. Put feature-specific components, hooks, and view logic in the corresponding feature.

## 3. API communication

- Communicate with the backend only through documented API contracts.
- Use a centralized API client.
- Prefer a generated TypeScript client from OpenAPI.
- Do not duplicate API request/response types manually when generated types are available.
- Handle loading, empty, success, and error states.
- Handle authentication expiry and unauthorized responses consistently.
- Do not call Prisma or connect to PostgreSQL from the frontend.
- Do not expose backend secrets in browser bundles.

## 4. Business logic boundaries

The frontend may perform presentation-only calculations, such as formatting, totals preview, or input assistance, but the backend must calculate and confirm authoritative business values.

- Never treat a frontend price calculation as final.
- Never calculate or mutate stock as the source of truth.
- Never decide whether a user is authorized based only on UI state.
- Never implement order or production state transitions independently.
- Display backend validation errors in a user-friendly way.

If a live price preview is needed, call the backend pricing endpoint.

## 5. Forms and validation

- Use schema-based validation where appropriate.
- Client validation improves usability but does not replace backend validation.
- Reuse field components and consistent error presentation.
- Prevent accidental duplicate submissions.
- Clearly distinguish unsaved changes from persisted data.
- Confirm destructive or irreversible actions.
- Preserve user input when recoverable API errors occur.

## 6. State management

- Keep state local by default.
- Use shared/global state only when multiple features genuinely need it.
- Treat server data as server state; use a suitable query/cache solution if needed.
- Do not duplicate the backend database in a global client store.
- Define cache invalidation/refetch behavior after mutations.
- Avoid storing sensitive data in browser storage unless there is a justified, secure design.

## 7. UI and accessibility

- Build reusable, consistent UI components.
- Keep feature components focused and reasonably small.
- Follow responsive design requirements.
- Support keyboard navigation and accessible labels.
- Use semantic HTML.
- Provide visible focus states.
- Ensure tables and forms remain usable with large datasets.
- Keep formatting of dates, numbers, dimensions, and currency consistent with locale and business requirements.

## 8. Security

- Frontend route guards are for user experience only; backend authorization is mandatory.
- Do not hardcode secrets.
- Do not trust client-provided user IDs, prices, permissions, or stock values.
- Sanitize or safely render user-generated content.
- Avoid exposing unnecessary customer or operational data.

## 9. Testing and quality

- Unit-test non-trivial UI logic and hooks.
- Component-test important forms and interactive components.
- E2E-test critical user journeys.
- Test loading, empty, error, and permission-denied states.
- Run TypeScript strict checks, ESLint, tests, and production build in CI.
- Do not suppress errors to make CI pass.

## 10. Definition of Done

A frontend feature is complete only when:
- It follows the feature structure.
- It uses the documented backend API.
- It handles loading, empty, error, and success states.
- It handles permissions and validation feedback correctly.
- It is responsive and accessible.
- It has appropriate tests.
- It passes CI checks.
