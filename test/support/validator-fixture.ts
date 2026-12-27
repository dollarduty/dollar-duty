// The protocol validator's oracle for tests: shapes learned from the desktop-written sample budget.
import { join } from 'node:path';
import { deriveShapesFromBudgets, type Shapes } from '../harness/validator';
import { nodeIO } from '../harness/node-io';

export const FIXTURE_BUDGET = join(__dirname, '..', 'fixtures', 'Test~D293CE43.ynab4');

let shapes: Promise<Shapes> | undefined;
export const fixtureShapes = () => (shapes ??= deriveShapesFromBudgets(nodeIO, [FIXTURE_BUDGET]).then((d) => d.shapes));
