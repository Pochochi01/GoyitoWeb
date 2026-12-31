-- ════════════════════════════════════════════════════════════════
--  Mercado Pago vía OAuth — integraciones de pago
--
--  Solo CREA tablas nuevas. No modifica ni borra datos existentes.
--  Reversión: mp_oauth_migration_down.sql
--
--  Aplicar:
--    mysql -u <usuario> -p <base> < backend/database/mp_oauth_migration.sql
-- ════════════════════════════════════════════════════════════════

-- Una fila por proveedor (la tienda tiene UNA cuenta de cobro por proveedor).
-- Tokens y client secret se guardan cifrados (AES-256-GCM, clave en
-- INTEGRATIONS_ENC_KEY, nunca en la base).
CREATE TABLE IF NOT EXISTS payment_integrations (
  id                 INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  provider           VARCHAR(30)   NOT NULL,                 -- 'mercadopago'
  status             ENUM('disconnected','connected','requires_reconnect','error')
                                   NOT NULL DEFAULT 'disconnected',

  -- Credenciales de la aplicación OAuth (solo si no vienen por variables de entorno)
  app_client_id      VARCHAR(100)  DEFAULT NULL,
  app_client_secret_enc TEXT       DEFAULT NULL,
  app_redirect_uri   VARCHAR(500)  DEFAULT NULL,

  -- Cuenta vinculada (datos NO sensibles para mostrar)
  account_id         VARCHAR(50)   DEFAULT NULL,             -- user_id de MP
  account_nickname   VARCHAR(120)  DEFAULT NULL,
  account_email_hint VARCHAR(120)  DEFAULT NULL,             -- enmascarado
  account_site_id    VARCHAR(10)   DEFAULT NULL,
  live_mode          TINYINT(1)    DEFAULT NULL,
  public_key         VARCHAR(100)  DEFAULT NULL,             -- pública por diseño

  -- Tokens (cifrados)
  access_token_enc   TEXT          DEFAULT NULL,
  refresh_token_enc  TEXT          DEFAULT NULL,
  token_expires_at   DATETIME      DEFAULT NULL,
  scope              VARCHAR(255)  DEFAULT NULL,

  linked_at          DATETIME      DEFAULT NULL,
  last_refresh_at    DATETIME      DEFAULT NULL,
  last_verified_at   DATETIME      DEFAULT NULL,
  last_error         VARCHAR(500)  DEFAULT NULL,
  last_error_at      DATETIME      DEFAULT NULL,
  created_at         TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_integrations_provider (provider)    -- una cuenta activa por proveedor
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Auditoría de operaciones sensibles (conectar, desconectar, credenciales,
-- renovaciones fallidas). Nunca contiene tokens ni secretos.
CREATE TABLE IF NOT EXISTS integration_audit_log (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  provider    VARCHAR(30)     NOT NULL,
  action      VARCHAR(40)     NOT NULL,   -- connect, disconnect, app_config, refresh, refresh_failed, verify, oauth_error
  user_id     INT             DEFAULT NULL,
  detail      VARCHAR(500)    DEFAULT NULL,
  ip          VARCHAR(45)     DEFAULT NULL,
  created_at  TIMESTAMP       DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_provider_created (provider, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO payment_integrations (provider, status) VALUES ('mercadopago', 'disconnected');
