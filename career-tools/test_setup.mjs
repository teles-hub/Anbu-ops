#!/usr/bin/env node
// Non-TTY environments must never fall back to visible input for private contact fields.
import assert from 'node:assert/strict';
import { readHidden } from './setup.mjs';

const value = await readHidden('Contato de teste');
assert.equal(value, null, 'sem TTY, o setup deve pular a coleta e não aceitar entrada visível');
console.log('test_setup: ok (non-TTY skips sensitive input)');
