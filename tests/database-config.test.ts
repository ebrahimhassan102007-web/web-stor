import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import tls from "node:tls";
import { Client, Pool } from "pg";
import {
  assertDatabaseConfigured,
  isLoopbackHost,
  parseDatabaseCaCert,
  resolveDatabaseConnectionConfig,
} from "../src/lib/db/config";

type CertFixtures = {
  dir: string;
  caCert: string;
  otherCaCert: string;
  localhostCert: string;
  localhostKey: string;
  ipCert: string;
  ipKey: string;
  wrongHostCert: string;
  wrongHostKey: string;
  untrustedCert: string;
  untrustedKey: string;
};

function generateCertFixtures(): CertFixtures {
  const dir = mkdtempSync(path.join(os.tmpdir(), "evora-db-tls-"));

  const createCa = (prefix: string, cn: string) => {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        path.join(dir, `${prefix}.key`),
        "-out",
        path.join(dir, `${prefix}.crt`),
        "-days",
        "2",
        "-subj",
        `/CN=${cn}`,
        "-addext",
        "basicConstraints=critical,CA:TRUE",
        "-addext",
        "keyUsage=critical,keyCertSign,cRLSign",
      ],
      { stdio: "ignore" },
    );
  };

  const createLeaf = (
    name: string,
    cn: string,
    san: string,
    caPrefix: string,
  ) => {
    const keyPath = path.join(dir, `${name}.key`);
    const csrPath = path.join(dir, `${name}.csr`);
    const extPath = path.join(dir, `${name}.cnf`);
    const crtPath = path.join(dir, `${name}.crt`);
    execFileSync(
      "openssl",
      [
        "req",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        keyPath,
        "-out",
        csrPath,
        "-subj",
        `/CN=${cn}`,
      ],
      { stdio: "ignore" },
    );
    writeFileSync(
      extPath,
      [
        `subjectAltName=${san}`,
        "basicConstraints=CA:FALSE",
        "keyUsage=digitalSignature,keyEncipherment",
        "extendedKeyUsage=serverAuth",
      ].join("\n"),
    );
    execFileSync(
      "openssl",
      [
        "x509",
        "-req",
        "-in",
        csrPath,
        "-CA",
        path.join(dir, `${caPrefix}.crt`),
        "-CAkey",
        path.join(dir, `${caPrefix}.key`),
        "-CAcreateserial",
        "-out",
        crtPath,
        "-days",
        "2",
        "-extfile",
        extPath,
      ],
      { stdio: "ignore" },
    );
    return {
      cert: readFileSync(crtPath, "utf8"),
      key: readFileSync(keyPath, "utf8"),
    };
  };

  createCa("ca", "Evora-Test-Root-CA");
  createCa("other-ca", "Untrusted-Other-CA");

  const localhostLeaf = createLeaf(
    "localhost",
    "localhost",
    "DNS:localhost",
    "ca",
  );
  const ipLeaf = createLeaf("ip", "127.0.0.1", "IP:127.0.0.1", "ca");
  const wrongHostLeaf = createLeaf(
    "wrong-host",
    "wrong.example.invalid",
    "DNS:wrong.example.invalid",
    "ca",
  );
  const untrustedLeaf = createLeaf(
    "untrusted",
    "localhost",
    "DNS:localhost,IP:127.0.0.1",
    "other-ca",
  );

  return {
    dir,
    caCert: readFileSync(path.join(dir, "ca.crt"), "utf8"),
    otherCaCert: readFileSync(path.join(dir, "other-ca.crt"), "utf8"),
    localhostCert: localhostLeaf.cert,
    localhostKey: localhostLeaf.key,
    ipCert: ipLeaf.cert,
    ipKey: ipLeaf.key,
    wrongHostCert: wrongHostLeaf.cert,
    wrongHostKey: wrongHostLeaf.key,
    untrustedCert: untrustedLeaf.cert,
    untrustedKey: untrustedLeaf.key,
  };
}

function buildPgMessage(typeByte: number, payload: Buffer): Buffer {
  const frame = Buffer.alloc(1 + 4 + payload.length);
  frame.writeUInt8(typeByte, 0);
  frame.writeInt32BE(4 + payload.length, 1);
  payload.copy(frame, 5);
  return frame;
}

function buildSelectOneResponse(): Buffer {
  // RowDescription ('T') for 1 int4 column "?column?"
  const colName = Buffer.from("?column?\0", "utf8");
  const rowDescPayload = Buffer.alloc(2 + colName.length + 18);
  rowDescPayload.writeInt16BE(1, 0);
  colName.copy(rowDescPayload, 2);
  const offset = 2 + colName.length;
  rowDescPayload.writeInt32BE(0, offset); // table OID
  rowDescPayload.writeInt16BE(0, offset + 4); // attr num
  rowDescPayload.writeInt32BE(23, offset + 6); // int4 OID
  rowDescPayload.writeInt16BE(4, offset + 10); // type size
  rowDescPayload.writeInt32BE(-1, offset + 12); // type mod
  rowDescPayload.writeInt16BE(0, offset + 16); // text format

  // DataRow ('D'): 1 column, len 1, "1"
  const dataRowPayload = Buffer.from([0, 1, 0, 0, 0, 1, 0x31]);
  // CommandComplete ('C'): "SELECT 1\0"
  const cmdCompletePayload = Buffer.from("SELECT 1\0", "utf8");
  // ReadyForQuery ('Z'): 'I'
  const readyPayload = Buffer.from("I", "utf8");

  return Buffer.concat([
    buildPgMessage(0x54, rowDescPayload),
    buildPgMessage(0x44, dataRowPayload),
    buildPgMessage(0x43, cmdCompletePayload),
    buildPgMessage(0x5a, readyPayload),
  ]);
}

async function startTlsPostgresStub(options: {
  cert: string;
  key: string;
}): Promise<{
  port: number;
  observedSni: Array<string | undefined>;
  close: () => Promise<void>;
}> {
  const observedSni: Array<string | undefined> = [];
  const sockets = new Set<net.Socket>();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => undefined);

    socket.once("data", (firstChunk) => {
      // Postgres SSLRequest packet: length=8, code=80877103 (0x04d2162f)
      const isSslRequest =
        firstChunk.length === 8 && firstChunk.readInt32BE(4) === 80877103;
      if (!isSslRequest) {
        socket.destroy();
        return;
      }

      socket.write("S");
      const tlsSocket = new tls.TLSSocket(socket, {
        isServer: true,
        cert: options.cert,
        key: options.key,
        SNICallback: (servername, cb) => {
          observedSni.push(servername);
          cb(null, tls.createSecureContext({ cert: options.cert, key: options.key }));
        },
      });
      sockets.add(tlsSocket);
      tlsSocket.on("close", () => sockets.delete(tlsSocket));
      tlsSocket.on("error", () => undefined);

      let startupDone = false;
      tlsSocket.on("data", (data) => {
        if (!startupDone) {
          startupDone = true;
          const authOk = buildPgMessage(0x52, Buffer.from([0, 0, 0, 0]));
          const ready = buildPgMessage(0x5a, Buffer.from("I", "utf8"));
          tlsSocket.write(Buffer.concat([authOk, ready]));
          return;
        }
        // Simple Query ('Q') or Terminate ('X')
        if (data[0] === 0x51) {
          tlsSocket.write(buildSelectOneResponse());
        } else if (data[0] === 0x58) {
          tlsSocket.end();
        }
      });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");

  return {
    port: address.port,
    observedSni,
    close: async () => {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

let fixtures: CertFixtures;

test.before(() => {
  fixtures = generateCertFixtures();
});

test.after(() => {
  if (fixtures?.dir) {
    rmSync(fixtures.dir, { recursive: true, force: true });
  }
});

test("loopback and IP classification audit matches the required 13-row matrix", () => {
  const matrix: ReadonlyArray<{ host: string; expectedLoopback: boolean; urlHost?: string }> = [
    { host: "localhost", expectedLoopback: true },
    { host: "localhost.", expectedLoopback: true },
    { host: "127.0.0.1", expectedLoopback: true },
    { host: "127.255.255.255", expectedLoopback: true },
    { host: "::1", expectedLoopback: true, urlHost: "[::1]" },
    { host: "0.0.0.0", expectedLoopback: false },
    { host: "::", expectedLoopback: false, urlHost: "[::]" },
    { host: "10.0.0.1", expectedLoopback: false },
    { host: "172.16.0.1", expectedLoopback: false },
    { host: "192.168.1.1", expectedLoopback: false },
    { host: "169.254.1.1", expectedLoopback: false },
    { host: "fe80::1", expectedLoopback: false, urlHost: "[fe80::1]" },
    { host: "db.example.com", expectedLoopback: false },
  ];

  for (const row of matrix) {
    assert.equal(
      isLoopbackHost(row.host),
      row.expectedLoopback,
      `isLoopbackHost(${row.host}) expected ${row.expectedLoopback}`,
    );

    const urlHost = row.urlHost ?? row.host;
    const url = `postgresql://user:secret@${urlHost}:5432/evora`;

    if (row.expectedLoopback) {
      const cfg = resolveDatabaseConnectionConfig({ DATABASE_URL: url });
      assert.equal(cfg.isLoopback, true, row.host);
      assert.equal(cfg.ssl, false, row.host);
    } else {
      assert.throws(
        () => resolveDatabaseConnectionConfig({ DATABASE_URL: url }),
        /CA.*required|required.*CA/i,
        `missing CA must fail closed for ${row.host}`,
      );
      const withCa = resolveDatabaseConnectionConfig({
        DATABASE_URL: url,
        DATABASE_CA_CERT: fixtures.caCert,
      });
      assert.equal(withCa.isLoopback, false, row.host);
      assert.notEqual(withCa.ssl, false, row.host);
      if (withCa.ssl !== false) {
        assert.equal(withCa.ssl.rejectUnauthorized, true, row.host);
        assert.equal(withCa.ssl.ca, fixtures.caCert.trim(), row.host);
        assert.equal("checkServerIdentity" in withCa.ssl, false, row.host);
      }
    }
  }
});

test("remote PostgreSQL hosts fail closed when DATABASE_CA_CERT is missing", () => {
  for (const host of [
    "db.example.invalid",
    "aws-0-eu-west-2.pooler.supabase.com",
    "198.51.100.10",
    "[2001:db8::1]",
    // Private RFC1918, link-local, unspecified, and container hostnames must NOT be treated as safe loopback.
    "10.0.0.5",
    "172.16.0.5",
    "192.168.1.10",
    "169.254.169.254",
    "0.0.0.0",
    "[fe80::1]",
    "[fc00::1]",
    "postgres",
    "host.docker.internal",
    "localhost.evil.test",
  ]) {
    assert.throws(
      () =>
        resolveDatabaseConnectionConfig({
          DATABASE_URL: `postgresql://user:super-secret@${host}:5432/evora`,
        }),
      /DATABASE_CA_CERT/,
      `expected missing CA rejection for remote host ${host}`,
    );
    assert.throws(
      () =>
        assertDatabaseConfigured({
          DATABASE_URL: `postgresql://user:super-secret@${host}:5432/evora`,
        }),
      /DATABASE_CA_CERT/,
    );
  }
});

test("malformed, non-PEM, or private-key DATABASE_CA_CERT values fail closed", () => {
  const invalidValues = [
    "",
    "   ",
    "not-a-certificate",
    "-----BEGIN CERTIFICATE-----\nnot-valid-base64\n-----END CERTIFICATE-----",
    "-----BEGIN CERTIFICATE-----\nAAAA",
    `${fixtures.caCert}\njunk-after-pem`,
    fixtures.localhostKey,
  ];

  for (const badCa of invalidValues) {
    if (badCa.trim() === "") {
      assert.throws(() => parseDatabaseCaCert(badCa), /DATABASE_CA_CERT/);
    } else {
      assert.throws(() => parseDatabaseCaCert(badCa), /DATABASE_CA_CERT/);
      assert.throws(
        () =>
          resolveDatabaseConnectionConfig({
            DATABASE_URL: "postgresql://user:pass@db.example.invalid:5432/evora",
            DATABASE_CA_CERT: badCa,
          }),
        /DATABASE_CA_CERT/,
      );
      // Even loopback fails closed if a broken CA is explicitly provided.
      assert.throws(
        () =>
          resolveDatabaseConnectionConfig({
            DATABASE_URL: "postgresql://user:pass@localhost:5432/evora_test",
            DATABASE_CA_CERT: badCa,
          }),
        /DATABASE_CA_CERT/,
      );
    }
  }
});

test("valid CA (including \\n-escaped and multi-cert chains) is retained and URL SSL params are stripped before pg parsing", () => {
  const escapedBundle = `${fixtures.caCert}\n${fixtures.otherCaCert}`.replace(/\n/g, "\\n");
  const config = resolveDatabaseConnectionConfig({
    DATABASE_URL:
      "postgresql://smoke:example-pass@db.example.invalid:5432/evora?sslmode=disable&SSLMODE=no-verify&ssl=0&sslrootcert=/etc/ssl/cert.pem&sslcert=/tmp/c.pem&sslkey=/tmp/k.pem&uselibpqcompat=true&sslnegotiation=direct&application_name=evora",
    DATABASE_CA_CERT: escapedBundle,
  });

  assert.equal(config.isLoopback, false);
  assert.notEqual(config.ssl, false);
  if (config.ssl === false) return;

  assert.equal(config.ssl.rejectUnauthorized, true);
  assert.equal(config.ssl.minVersion, "TLSv1.2");
  assert.equal("checkServerIdentity" in config.ssl, false);
  assert.ok(config.ssl.ca.includes("BEGIN CERTIFICATE"));

  const parsedUrl = new URL(config.connectionString);
  for (const key of [
    "ssl",
    "sslmode",
    "SSLMODE",
    "sslrootcert",
    "sslcert",
    "sslkey",
    "uselibpqcompat",
    "sslnegotiation",
  ]) {
    assert.equal(parsedUrl.searchParams.has(key), false, `stripped ${key}`);
  }
  assert.equal(parsedUrl.searchParams.get("application_name"), "evora");

  // Verify pg-connection-string + pg@8.23.0 do NOT clobber our explicit ssl
  // object even if PGSSLMODE is weakened in the process environment.
  const prevPgSslMode = process.env.PGSSLMODE;
  process.env.PGSSLMODE = "no-verify";
  try {
    const client = new Client({
      connectionString: config.connectionString,
      ssl: config.ssl,
    });
    const sslParam = (
      client as unknown as {
        connectionParameters: { ssl: Record<string, unknown> };
      }
    ).connectionParameters.ssl;
    assert.equal(typeof sslParam, "object");
    assert.equal(sslParam.rejectUnauthorized, true);
    assert.equal(sslParam.ca, config.ssl.ca);
    assert.equal(sslParam.checkServerIdentity, undefined);
  } finally {
    if (prevPgSslMode === undefined) {
      delete process.env.PGSSLMODE;
    } else {
      process.env.PGSSLMODE = prevPgSslMode;
    }
  }
});

test("loopback development targets explicitly disable TLS only when no CA is set", () => {
  for (const localUrl of [
    "postgres://evora:evora@localhost:5432/evora_test",
    "postgres://evora:evora@127.0.0.1:5432/evora_test?sslmode=disable",
    "postgresql://evora:evora@[::1]:5432/evora_test",
  ]) {
    const config = resolveDatabaseConnectionConfig({ DATABASE_URL: localUrl });
    assert.equal(config.isLoopback, true);
    assert.equal(config.ssl, false);
    assert.equal(new URL(config.connectionString).searchParams.has("sslmode"), false);
  }

  const withCa = resolveDatabaseConnectionConfig({
    DATABASE_URL: "postgres://evora:evora@localhost:5432/evora_test",
    DATABASE_CA_CERT: fixtures.caCert,
  });
  assert.equal(withCa.isLoopback, true);
  assert.notEqual(withCa.ssl, false);
});

test("SSL URL override rejection covers scenarios A through G", () => {
  const scenarios: ReadonlyArray<{
    name: string;
    query: string;
    strippedKeys: readonly string[];
  }> = [
    {
      name: "A: sslmode=verify-full",
      query: "sslmode=verify-full",
      strippedKeys: ["sslmode"],
    },
    {
      name: "B: sslmode=no-verify",
      query: "sslmode=no-verify",
      strippedKeys: ["sslmode"],
    },
    {
      name: "C: sslrootcert=/tmp/evil8.pem",
      query: "sslrootcert=/tmp/evil8.pem",
      strippedKeys: ["sslrootcert"],
    },
  ];

  for (const scenario of scenarios) {
    const config = resolveDatabaseConnectionConfig({
      DATABASE_URL: `postgresql://u:p@db.example.invalid:5432/evora?${scenario.query}&application_name=evora`,
      DATABASE_CA_CERT: fixtures.caCert,
    });
    assert.notEqual(config.ssl, false, scenario.name);
    if (config.ssl === false) return;

    assert.equal(config.ssl.rejectUnauthorized, true, scenario.name);
    assert.equal(config.ssl.ca, fixtures.caCert.trim(), scenario.name);
    assert.equal("checkServerIdentity" in config.ssl, false, scenario.name);

    const parsed = new URL(config.connectionString);
    for (const key of scenario.strippedKeys) {
      assert.equal(parsed.searchParams.has(key), false, `${scenario.name}: ${key}`);
    }
    assert.equal(parsed.searchParams.get("application_name"), "evora", scenario.name);

    const client = new Client({
      connectionString: config.connectionString,
      ssl: config.ssl,
    });
    const sslParam = (
      client as unknown as {
        connectionParameters: { ssl: Record<string, unknown> };
      }
    ).connectionParameters.ssl;
    assert.equal(sslParam.rejectUnauthorized, true, scenario.name);
    assert.equal(sslParam.ca, config.ssl.ca, scenario.name);
    assert.equal(sslParam.checkServerIdentity, undefined, scenario.name);
  }

  for (const badQuery of [
    "host=attacker.example.com", // D
    "hostaddr=1.2.3.4", // E
    "hostaddr_replica=5.6.7.8", // F
    "Host=attacker.example.com", // G
    "HostAddr=1.2.3.4", // G
    "HoStAdDr_RePlIcA=5.6.7.8", // G
  ]) {
    assert.throws(
      () =>
        resolveDatabaseConnectionConfig({
          DATABASE_URL: `postgresql://u:p@db.example.invalid:5432/evora?${badQuery}`,
          DATABASE_CA_CERT: fixtures.caCert,
        }),
      /host override/,
      `expected rejection for ${badQuery}`,
    );
  }
});

test("remote host overrides remain rejected", () => {
  for (const badUrl of [
    "postgres://smoke:example@localhost:5432/evora_test?host=db.example.invalid",
    "postgres://smoke:example@localhost:5432/evora_test?hostaddr=198.51.100.1",
    "postgres://smoke:example@localhost:5432/evora_test?HOST=db.example.invalid",
  ]) {
    assert.throws(
      () =>
        resolveDatabaseConnectionConfig({
          DATABASE_URL: badUrl,
          DATABASE_CA_CERT: fixtures.caCert,
        }),
      /host override/,
    );
  }
});

test("errors and redaction never expose DATABASE_URL, credentials, or DATABASE_CA_CERT contents", () => {
  const secretUrl =
    "postgresql://secret_user_token:SuperSecretPass123!@db.example.invalid:5432/evora";
  try {
    resolveDatabaseConnectionConfig({ DATABASE_URL: secretUrl });
    assert.fail("expected error");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    assert.equal(message.includes("secret_user_token"), false);
    assert.equal(message.includes("SuperSecretPass123"), false);
    assert.equal(message.includes("db.example.invalid"), false);
  }

  const marker = "SECRET-PEM-MARKER-DO-NOT-LOG";
  const malformedCa = `-----BEGIN CERTIFICATE-----\n${marker}\n-----END CERTIFICATE-----`;
  try {
    resolveDatabaseConnectionConfig({
      DATABASE_URL: secretUrl,
      DATABASE_CA_CERT: malformedCa,
    });
    assert.fail("expected error");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    assert.equal(message.includes(marker), false);
    assert.equal(message.includes("secret_user_token"), false);
    assert.equal(message.includes("SuperSecretPass123"), false);
  }
});

test("TLS handshake: real pg.Pool connects over verified TLS when CA and DNS hostname match", async () => {
  const server = await startTlsPostgresStub({
    cert: fixtures.localhostCert,
    key: fixtures.localhostKey,
  });

  const config = resolveDatabaseConnectionConfig({
    DATABASE_URL: `postgresql://u:p@localhost:${server.port}/evora?sslmode=disable&ssl=no-verify`,
    DATABASE_CA_CERT: fixtures.caCert,
  });
  const pool = new Pool({
    connectionString: config.connectionString,
    ssl: config.ssl,
    max: 1,
  });

  try {
    const result = await pool.query<{ "?column?": number }>("select 1");
    assert.equal(result.rows[0]?.["?column?"], 1);
    assert.equal(server.observedSni[0], "localhost");
  } finally {
    await pool.end();
    await server.close();
  }
});

test("TLS handshake: real pg.Pool connects over verified TLS when CA and IP SAN match", async () => {
  const server = await startTlsPostgresStub({
    cert: fixtures.ipCert,
    key: fixtures.ipKey,
  });

  const config = resolveDatabaseConnectionConfig({
    DATABASE_URL: `postgresql://u:p@127.0.0.1:${server.port}/evora`,
    DATABASE_CA_CERT: fixtures.caCert,
  });
  const pool = new Pool({
    connectionString: config.connectionString,
    ssl: config.ssl,
    max: 1,
  });

  try {
    const result = await pool.query<{ "?column?": number }>("select 1");
    assert.equal(result.rows[0]?.["?column?"], 1);
  } finally {
    await pool.end();
    await server.close();
  }
});

test("TLS handshake: real pg.Pool rejects untrusted CA even if URL attempts sslmode=no-verify", async () => {
  const server = await startTlsPostgresStub({
    cert: fixtures.untrustedCert,
    key: fixtures.untrustedKey,
  });

  const config = resolveDatabaseConnectionConfig({
    DATABASE_URL: `postgresql://u:p@localhost:${server.port}/evora?sslmode=no-verify&ssl=0&sslnegotiation=direct`,
    DATABASE_CA_CERT: fixtures.caCert,
  });
  const pool = new Pool({
    connectionString: config.connectionString,
    ssl: config.ssl,
    max: 1,
  });

  try {
    await assert.rejects(
      () => pool.query("select 1"),
      (err: unknown) => {
        const code = (err as { code?: unknown }).code;
        return (
          code === "SELF_SIGNED_CERT_IN_CHAIN" ||
          code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE"
        );
      },
    );
  } finally {
    await pool.end();
    await server.close();
  }
});

test("TLS handshake: real pg.Pool rejects DNS hostname mismatch with trusted CA", async () => {
  const server = await startTlsPostgresStub({
    cert: fixtures.wrongHostCert,
    key: fixtures.wrongHostKey,
  });

  const config = resolveDatabaseConnectionConfig({
    DATABASE_URL: `postgresql://u:p@localhost:${server.port}/evora`,
    DATABASE_CA_CERT: fixtures.caCert,
  });
  const pool = new Pool({
    connectionString: config.connectionString,
    ssl: config.ssl,
    max: 1,
  });

  try {
    await assert.rejects(
      () => pool.query("select 1"),
      (err: unknown) =>
        (err as { code?: unknown }).code === "ERR_TLS_CERT_ALTNAME_INVALID",
    );
  } finally {
    await pool.end();
    await server.close();
  }
});

test("TLS handshake: real pg.Pool rejects IP address mismatch against localhost DNS cert", async () => {
  const server = await startTlsPostgresStub({
    cert: fixtures.localhostCert,
    key: fixtures.localhostKey,
  });

  const config = resolveDatabaseConnectionConfig({
    DATABASE_URL: `postgresql://u:p@127.0.0.1:${server.port}/evora`,
    DATABASE_CA_CERT: fixtures.caCert,
  });
  const pool = new Pool({
    connectionString: config.connectionString,
    ssl: config.ssl,
    max: 1,
  });

  try {
    await assert.rejects(
      () => pool.query("select 1"),
      (err: unknown) =>
        (err as { code?: unknown }).code === "ERR_TLS_CERT_ALTNAME_INVALID",
    );
  } finally {
    await pool.end();
    await server.close();
  }
});
