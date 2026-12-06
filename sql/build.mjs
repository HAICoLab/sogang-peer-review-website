// Writes sql/<prefix>.sql for every course in courses/*.json from sql/template.sql.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const template = readFileSync(new URL('./template.sql', import.meta.url), 'utf8');
export function render(course) {
  const values = { ...course, COURSE: course.course };
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`courses/${course.prefix}.json has no "${key}"`);
    if (!/^[\w]+$/.test(String(values[key]))) throw new Error(`"${key}" must be letters, digits or underscores`);
    return values[key];
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = new URL('../courses/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const course = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    writeFileSync(new URL(`./${course.prefix}.sql`, import.meta.url), render(course));
    console.log(`sql/${course.prefix}.sql`);
  }
}
