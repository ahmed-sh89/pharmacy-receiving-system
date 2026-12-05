# PharmFlow Master Spec Addendum — B10 Clean17

Cloud synchronization must use a single startup authority flight. Periodic and lifecycle reads wait for that flight. Local autosave may persist locally at its existing cadence but must not trigger an unchanged Supabase cloud-workspace write. Clean16 adaptive read cadence remains the baseline.


## Current module scope — verified 6 December 2026

Production modules on `main`: Receiving (Orders, Active Order Manifest, Handheld, Needs Review, Reports, email), Receiving History, Item Movement and Transfer import, Archive and Returns Archive, Global GTIN / Identifier V2 with Owner Export V2, Expiry (desktop and Handheld), Duty, and Access Management (System Owner, Pharmacy Admin email or code sign-in, activation and empty-pharmacy deletion). Invariants are listed in `CLAUDE.md`, and file ownership in `docs/PHARMFLOW_CODE_MAP.md`. Feature-level approved behavior remains in the Decision Register and the dated release records.
