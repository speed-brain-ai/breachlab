#!/usr/bin/env node
// Turns on code signing with Azure Artifact Signing (formerly Trusted Signing) for the Windows build.
// Used by .github/workflows/release.yml before `npm run dist`; it changes package.json of the CI checkout only.
// Without the settings below the build stays unsigned (and this script says so).
//
// Repository variables (Settings -> Secrets and variables -> Actions -> Variables):
//   AZURE_SIGN_ENDPOINT    e.g. https://weu.codesigning.azure.net/ (region of the signing account)
//   AZURE_SIGN_ACCOUNT     name of the Artifact Signing account
//   AZURE_SIGN_PROFILE     name of the certificate profile (public trust)
//   AZURE_SIGN_PUBLISHER   publisher name exactly as the certificate's CN, e.g. "speedbrain GmbH"
// Repository secrets (read by electron-builder, never by this script):
//   AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET   an app registration with the role
//                                                           "Artifact Signing Certificate Profile Signer"
'use strict';
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'package.json');
const vars = ['AZURE_SIGN_ENDPOINT', 'AZURE_SIGN_ACCOUNT', 'AZURE_SIGN_PROFILE', 'AZURE_SIGN_PUBLISHER'];
const secrets = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET'];
const missing = vars.concat(secrets).filter(k => !(process.env[k] || '').trim());

function output(signed) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `signed=${signed}\n`);
}

if (missing.length === vars.length + secrets.length) {
  console.log('Code signing is not set up: the build stays unsigned (see docs/RELEASING.md, "Code signing").');
  output(false);
  process.exit(0);
}
if (missing.length) {
  // partly configured is a mistake: fail instead of shipping an unsigned build by accident
  console.error(`Code signing is only partly set up. Missing: ${missing.join(', ')}`);
  process.exit(1);
}
const endpoint = process.env.AZURE_SIGN_ENDPOINT.trim();
if (!/^https:\/\/[a-z0-9.-]+\.codesigning\.azure\.net\/?$/i.test(endpoint)) {
  console.error(`AZURE_SIGN_ENDPOINT does not look like an Artifact Signing endpoint: ${endpoint}`);
  process.exit(1);
}
const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
pkg.build = pkg.build || {};
// electron-builder 25 passes every extra azureSignOptions field to Invoke-TrustedSigning, so the publisher
// name goes to win.publisherName (it must match the certificate's CN)
pkg.build.win = Object.assign({}, pkg.build.win, {
  signAndEditExecutable: true,
  publisherName: process.env.AZURE_SIGN_PUBLISHER.trim(),
  azureSignOptions: {
    endpoint,
    certificateProfileName: process.env.AZURE_SIGN_PROFILE.trim(),
    codeSigningAccountName: process.env.AZURE_SIGN_ACCOUNT.trim()
  }
});
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
const o = pkg.build.win.azureSignOptions;
console.log(`Code signing on: ${o.codeSigningAccountName} / ${o.certificateProfileName} (${endpoint}), publisher "${pkg.build.win.publisherName}".`);
output(true);
