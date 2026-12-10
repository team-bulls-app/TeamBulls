import {test,expect} from '@playwright/test';

test('gordura stays mapped to its own food selector and does not jump on iPhone',async({page})=>{
  await page.goto('/food');
  await expect.poll(()=>page.evaluate(()=>!!window.TeamBullsStudentFoodChoices)).toBe(true);
  await page.evaluate(async()=>{meal.items+='\n1 porção de gordura\n1 porção de fruta';localStorage.setItem('tb-food-choice-fixture-meal',meal.items);await window.TeamBullsStudentFoodChoices.refresh(true);});
  const fat=page.getByLabel('Alimento 1 para 1 porção de gordura');
  const fruit=page.getByLabel('Alimento 1 para 1 porção de fruta');
  const fatRow=page.locator('[data-tb-food-row]').filter({has:fat});
  await expect(fat).toBeEnabled();
  await expect(fruit).toBeEnabled();

  const avocado=await fat.locator('option').filter({hasText:'Abacate'}).getAttribute('value');
  const banana=await fruit.locator('option').filter({hasText:'Banana'}).getAttribute('value');
  expect(avocado).toBeTruthy();
  expect(banana).toBeTruthy();

  await fat.selectOption(avocado);
  await expect(fat).toHaveValue(avocado);
  await expect(fruit).toHaveValue('');
  await fatRow.locator('[data-tb-food-save]').click();
  await expect(fatRow.locator('summary')).toContainText('Abacate');

  await page.reload();
  const reopenedFat=page.getByLabel('Alimento 1 para 1 porção de gordura');
  const reopenedFruit=page.getByLabel('Alimento 1 para 1 porção de fruta');
  const reopenedRow=page.locator('[data-tb-food-row]').filter({has:reopenedFat});
  await expect(reopenedFat).toHaveValue(avocado);
  await expect(reopenedFruit).toHaveValue('');

  await reopenedRow.locator('summary').click();
  await reopenedFat.scrollIntoViewIfNeeded();
  await reopenedFat.evaluate(element=>{window.__fatChoiceBeforeChange=element;});
  const before=await page.evaluate(()=>({scrollY:window.scrollY,top:document.querySelector('[data-tb-food-row] select[aria-label="Alimento 1 para 1 porção de gordura"]')?.getBoundingClientRect().top}));
  const eggYolk=await reopenedFat.locator('option').filter({hasText:'Gema de ovo'}).getAttribute('value');
  await reopenedFat.selectOption(eggYolk);
  await expect(reopenedRow.locator('summary')).toContainText('Gema de ovo');
  const after=await page.evaluate(()=>({scrollY:window.scrollY,top:document.querySelector('[data-tb-food-row] select[aria-label="Alimento 1 para 1 porção de gordura"]')?.getBoundingClientRect().top,connected:window.__fatChoiceBeforeChange?.isConnected}));
  expect(after.connected).toBe(true);
  expect(Math.abs(after.scrollY-before.scrollY)).toBeLessThanOrEqual(2);
  expect(Math.abs(after.top-before.top)).toBeLessThanOrEqual(2);
  expect(await reopenedFruit.inputValue()).toBe('');
});
