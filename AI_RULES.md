# AI Rules — ReadNovel

## Tech Stack

- **React 19** with TypeScript — UI framework and type safety
- **TanStack Router** — file-based routing; routes live in `src/routes/` and `src/router.tsx`
- **TanStack React Query** — server-state caching and data fetching
- **Tailwind CSS v4** — utility-first styling; design tokens in `src/styles.css`
- **shadcn/ui** — accessible component primitives in `src/components/ui/` (built on Radix UI)
- **Supabase** — authentication and database; client in `src/integrations/supabase/`
- **Drizzle ORM** — database schema in `drizzle/schema.ts`
- **Vitest** — unit and component testing in `src/test/`
- **Vite** — build tool and dev server
- **Zod** — schema validation, especially for forms and URL search params

## Library Usage Rules

### UI Components
- Use **shadcn/ui** components from `src/components/ui/` for all UI primitives (Button, Card, Dialog, Select, etc.). Do not rebuild these from scratch.
- Use **lucide-react** for icons. Do not use other icon libraries.
- Use **sonner** for toasts/notifications (`<Toaster />` is already in the root layout).
- Use **class-variance-authority** (`cva`) + **clsx** + **tailwind-merge** (`cn`) for component variant styling. Follow the pattern in `src/lib/utils.ts` and `src/components/ui/button.tsx`.

### Styling
- Use **Tailwind CSS** classes for all styling. Do not write custom CSS files unless absolutely necessary (e.g., global theme tokens in `src/styles.css`).
- Use the `cn()` utility from `@/lib/utils` to merge conditional classes.
- Respect the existing theme system (`SiteThemeProvider`, `data-theme` attribute). Do not hardcode colors that conflict with semantic tokens.
- All colors in `src/styles.css` must use `oklch` format.

### Routing
- Use **TanStack Router** with file-based routes in `src/routes/`. Keep the route tree in `src/router.tsx`.
- Use `createFileRoute` for page components. Use `Link` for navigation.
- Do not use React Router or any other routing library.

### Data Fetching
- Use **TanStack React Query** (`useSuspenseQuery`, `useQuery`, etc.) for all server state. Create `*Options` objects in `src/lib/` (e.g., `publicCatalogOptions`, `siteSettingsOptions`).
- Do not use `fetch` or `axios` directly in components for data fetching.

### Forms
- Use **react-hook-form** with **@hookform/resolvers** and **zod** for form validation.
- Use shadcn/ui form components (`Form`, `FormField`, `FormItem`, `FormLabel`, `FormControl`, `FormMessage`) from `src/components/ui/form.tsx`.

### Database & Auth
- Use **Supabase** client from `@/integrations/supabase/client` (browser) and `@/integrations/supabase/client.server` (server).
- Use **Drizzle ORM** for schema definitions in `drizzle/schema.ts`. Do not edit migrations directly; ask Lovable to change the schema.
- Do not store secrets or API keys in the database or browser code.

### Testing
- Use **Vitest** + **@testing-library/react** + **@testing-library/jest-dom** for tests in `src/test/`.
- Keep pure logic in `src/lib/` so it is testable without rendering components.

### Date & Utilities
- Use **date-fns** for date formatting and manipulation.
- Use **zod** for runtime validation at system boundaries (user input, URL params, API responses).

### Charts & Media
- Use **recharts** for charts/graphs.
- Use **embla-carousel-react** for carousels.
- Use **react-day-picker** for date pickers.

### AI
- Use `@lovable.dev/ai-gateway` for AI model calls. Keep `LOVABLE_API_KEY` out of browser code; route AI calls through server functions.