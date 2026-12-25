-- Permite URLs de release OTA tanto de CCO WMS (ota-v*/cco-ota-*.zip)
-- como de Rendiciones CCO (rendiciones-ota-v*/rendiciones-ota-*.zip).
alter table public.mobile_ota_bundles
  drop constraint if exists mobile_ota_github_url;

alter table public.mobile_ota_bundles
  add constraint mobile_ota_github_url check (
    download_url ~ '^https://github\.com/Lockowom/CCO_PTM/releases/download/(ota-v[0-9A-Za-z.+-]+/cco-ota-[0-9A-Za-z.+-]+|rendiciones-ota-v[0-9A-Za-z.+-]+/rendiciones-ota-[0-9A-Za-z.+-]+)\.zip$'
  );
