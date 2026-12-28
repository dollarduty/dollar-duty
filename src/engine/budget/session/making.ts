// A new budget in the YNAB folder: an empty one, or one with another app's contents. Its files are written at once, with this
// phone as its first device, and it is not opened here.
import { culturesOfCurrency, desktopCulture } from '../../core/desktop-cultures';
import type { Rules } from '../../core/math';
import type { NumberLook } from '../../core/number-look';
import { budgetNameProblem, createBudget, type NewBudget, writeNewBudget } from '../../sync';
import type { Desk } from './desk';
import { reason } from './problem';
import { importedReminders } from '../view';
import type { SideFiles } from './side-files';
import type { ImportSource } from './types';

export function createMaking(desk: Desk, sideFiles: SideFiles) {
  const { env, storage, read, save } = desk;

  /**
   * Desktop's Create New Budget (sync/create-budget.ts), in the YNAB folder, this month on the phone's clock. The phone is
   * the budget's device A from the start, as after a restore, so its first sync registers nothing new. The screens open it
   * as they open any budget they are given. `instead`, asked under the sync lock just before writing, may have a budget to
   * open in its place.
   */
  async function make(
    budget: NewBudget & { name: string; rules?: Rules; look?: NumberLook },
    instead: () => Promise<string | null> = async () => null,
  ): Promise<{ path: string; made: boolean }> {
    const { name, rules, look, ...b } = budget;
    const problem = budgetNameProblem(name);
    if (problem) throw new Error(problem);
    if (b.type !== 'Personal' && b.type !== 'Business') throw new Error(`There is no ${String(b.type)} budget.`);
    // Only a culture desktop has: it cannot open a budget in any other (and the money's format must be of its currency's).
    const money = desktopCulture(b.currencyLocale);
    if (!money || !culturesOfCurrency(money.iso).length)
      throw new Error(`YNAB4 has no currency format ${b.currencyLocale}.`);
    if (!desktopCulture(b.dateLocale)) throw new Error(`YNAB4 has no date format ${b.dateLocale}.`);
    desk.needsConnection('Creating a budget');
    const deviceGUID = env.newId();
    const made = await env.exclusive(async () => {
      const there = await instead();
      return (
        there ??
        createBudget(
          env.folder,
          '/YNAB',
          name,
          b,
          { deviceGUID, friendlyName: storage.choices.get().deviceName },
          desk.today().slice(0, 7),
          desk.hex,
          rules,
        )
      );
    });
    if (typeof made === 'string') return { path: made, made: false };
    storage.devices.remember(made.path, { deviceGUID, shortDeviceId: 'A' });
    if (rules === 'nynab') save(made.path, { ...read(made.path), rules });
    if (look)
      await sideFiles.keepLook(made.path, deviceGUID, b.currencyLocale, look).catch((e: unknown) => {
        throw new Error(
          `The budget was made, but without its number format (${reason(e)}). Open it, then choose the format in Settings.`,
        );
      });
    return { path: made.path, made: true };
  }

  /**
   * A budget made from another app's (`contents`, as engine/import converts it), written as `create` writes a new one, the
   * phone its device A. Refused unless every account comes out as the source has it.
   */
  async function importBudget({ name, contents, rules = 'ynab4', look }: ImportSource): Promise<string> {
    const problem = budgetNameProblem(name);
    if (problem) throw new Error(problem);
    const made = contents(desk.today(), rules);
    if (!made.report.ok) throw new Error(made.report.problems.join(' '));
    desk.needsConnection('Importing a budget');
    const deviceGUID = env.newId();
    const written = await env.exclusive(() =>
      writeNewBudget(
        env.folder,
        '/YNAB',
        name,
        made.entities,
        made.knowledge,
        { deviceGUID, friendlyName: storage.choices.get().deviceName },
        desk.hex,
        rules,
      ),
    );
    storage.devices.remember(written.path, { deviceGUID, shortDeviceId: 'A' });
    if (rules === 'nynab') save(written.path, { ...read(written.path), rules });
    // Which of its schedules only remind, beside the budget for every device. First: without it, opening the budget would enter those due.
    if (made.reminders) {
      try {
        await sideFiles.start(written.path, deviceGUID, 'schedules', importedReminders(made.reminders));
      } catch (e) {
        throw new Error(
          `The budget was made, but without which schedules only remind you, so it would enter them on their day (${reason(e)}). Delete it, then import again.`,
        );
      }
    }
    // Its targets, beside the budget for every device; YNAB 4 never reads them.
    if (Object.keys(made.targets).length) {
      try {
        await sideFiles.start(written.path, deviceGUID, 'targets', made.targets);
      } catch (e) {
        throw new Error(`The budget was made, but without its targets (${reason(e)}).`);
      }
    }
    // Its loans' details (rate, minimum payment, escrow), beside the budget the same way.
    if (Object.keys(made.loans).length) {
      try {
        await sideFiles.start(written.path, deviceGUID, 'loans', made.loans);
      } catch (e) {
        throw new Error(`The budget was made, but without its loans’ details (${reason(e)}).`);
      }
    }
    // How it writes numbers, the same way.
    if (look)
      await sideFiles.keepLook(written.path, deviceGUID, made.formats.currencyLocale, look).catch((e: unknown) => {
        throw new Error(
          `The budget was made, but without its number format (${reason(e)}). Open it, then choose the format in Settings.`,
        );
      });
    // How its payees fill in their category, beside the budget the same way.
    if (Object.keys(made.payees).length) {
      try {
        await sideFiles.start(written.path, deviceGUID, 'payees', made.payees);
      } catch (e) {
        throw new Error(`The budget was made, but without its payees’ category settings (${reason(e)}).`);
      }
    }
    // What its flags are called, the same way.
    if (Object.keys(made.flagNames).length) {
      try {
        await sideFiles.start(written.path, deviceGUID, 'flags', made.flagNames);
      } catch (e) {
        throw new Error(`The budget was made, but without its flags’ names (${reason(e)}).`);
      }
    }
    // The payees of its split lines, the same way.
    if (Object.keys(made.linePayees).length) {
      try {
        await sideFiles.start(written.path, deviceGUID, 'lines', made.linePayees);
      } catch (e) {
        throw new Error(`The budget was made, but without its split lines’ own payees (${reason(e)}).`);
      }
    }
    return written.path;
  }

  return { make, importBudget };
}
