import {test,expect} from '@playwright/test';
test('retoma um rascunho de vários alimentos após suspensão e permite cancelar sem perder a escolha salva',async({page})=>{
  await page.goto('/food');
  const row=page.locator('[data-tb-food-row]').filter({has:page.getByLabel('Alimento 1 para 1 porção de proteína')});
  const selector=row.locator('select').first();
  await expect(selector).toBeEnabled();
  await selector.selectOption({index:1});
  const original=await selector.inputValue();
  await row.locator('[data-tb-food-save]').click();
  await row.locator('details').evaluate(node=>node.open=true);
  await row.locator('[data-tb-food-add]').click();
  await row.locator('select').nth(1).selectOption({index:2});
  const other=await row.locator('select').nth(1).inputValue();
  await page.reload();
  await expect(row.locator('select')).toHaveCount(2);
  await expect(row.locator('select').nth(1)).toHaveValue(other);
  await expect(row.locator('[data-tb-food-save]')).toBeEnabled();
  await row.locator('[data-tb-food-cancel]').click();
  await expect(row.locator('select')).toHaveCount(1);
  await expect(selector).toHaveValue(original);
  await page.reload();await expect(row.locator('select')).toHaveCount(1);
  await expect(selector).toHaveValue(original);
});

test('rascunho continua disponível para revisão se a escolha salva mudou em outro aparelho',async({page})=>{
  await page.goto('/food');
  const row=page.locator('[data-tb-food-row]').filter({has:page.getByLabel('Alimento 1 para 1 porção de proteína')});
  await row.locator('select').first().selectOption({index:1});
  const choice=await row.locator('select').first().inputValue();
  await page.evaluate(()=>{
    const key=Object.keys(localStorage).find(k=>k.startsWith('team_bulls_food_draft_v1_'));
    const draft=JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key,JSON.stringify({...draft,base:'previous-version'}));
  });
  await page.reload();
  await expect(row.locator('select').first()).toHaveValue(choice);
  await expect(row.locator('[data-tb-food-status]')).toContainText('A escolha salva mudou');
  expect(await page.evaluate(()=>window.errors)).toEqual([]);
});

test('refeição longa permanece interativa e a confirmação de outra refeição preserva o seletor',async({page})=>{
  await page.goto('/food');
  await page.evaluate(async()=>{
    meal.items=Array(5).fill('1 porção de carboidrato\n1 porção de proteína\n1 porção de gordura').join('\n');
    variant.meals.push({id:'second',items:'1 porção de fruta'});
    MEAL_PLAN_CACHE.meals=variant.meals;await TeamBullsStudentFoodChoices.refresh(true);
  });
  const card=page.locator('.meal-card').first(),picker=card.locator('[data-tb-food-select]').nth(13);
  await picker.scrollIntoViewIfNeeded();
  await expect(picker).toBeVisible();await expect(picker).toBeEnabled();
  expect(await card.evaluate(node=>getComputedStyle(node).contentVisibility)).not.toBe('auto');
  await picker.evaluate(el=>window.testPicker=el);
  await page.evaluate(()=>{const card=document.querySelectorAll('.meal-card')[1],select=card.querySelector('select');select.selectedIndex=1;select.dispatchEvent(new Event('input',{bubbles:true}));card.querySelector('[data-tb-food-save]').click();});
  expect(await page.evaluate(()=>window.testPicker.isConnected)).toBe(true);
  await picker.selectOption({index:1});
  expect(await picker.inputValue()).toBeTruthy();
  expect(await page.evaluate(()=>window.errors)).toEqual([]);
});

test('dois alimentos dividem a porção, inclusive com desconto de diversos',async({page})=>{
  await page.goto('/food');
  await page.evaluate(async()=>{
    meal.items='1 porção de carboidrato\n2 porções de proteína';
    localStorage.setItem('tb-food-choice-fixture-meal',meal.items);
    await TeamBullsStudentFoodChoices.refresh(true);
  });
  const row=page.locator('[data-tb-food-row]').filter({has:page.getByLabel('Alimento 1 para 1 porção de carboidrato')});
  const select=row.locator('select'),amount=row.locator('[data-tb-food-quantity]'),save=row.locator('[data-tb-food-save]');
  await select.first().selectOption({label:'Pão Mandi'});
  await row.locator('[data-tb-food-add]').click();
  await select.nth(1).selectOption({label:'Batata-doce'});
  expect(await page.evaluate(()=>window.errors)).toEqual([]);
  await expect(amount.nth(0)).toContainText('25 g');
  await expect(amount.nth(1)).toHaveText('70 g');
  await expect(row.locator('[data-tb-food-distribution]')).toContainText('Distribuição completa');
  await expect(row.locator('[data-tb-food-distribution]')).toContainText('0,5 de Pão Mandi + 0,5 de Batata-doce');
  await expect(save).toBeEnabled();await save.click();
  await page.reload();await expect(row.locator('summary')).toContainText('Pão Mandi + Batata-doce');
  await page.evaluate(()=>{
    const mixed=mixedRow(),s=mixed.querySelector('select');s.value=[...s.options].find(o=>o.text.startsWith('Leite desnatado')).value;
    s.dispatchEvent(new Event('change',{bubbles:true}));mixed.querySelector('[data-tb-food-save]').click();
  });
  await expect(row.locator('summary')).toContainText('restam 0,5');
  await expect(amount.nth(0)).toContainText('12,5 g');await expect(amount.nth(1)).toHaveText('35 g');
  await row.locator('details').evaluate(el=>el.open=true);
  const portions=row.locator('[data-tb-food-portions]');
  await portions.first().fill('0,5'); await portions.nth(1).fill('0,5');
  await expect(save).toBeDisabled();
  await expect(row.locator('[data-tb-food-distribution]')).toContainText('Total atual: 1');
  await expect(row.locator('[data-tb-food-distribution]')).toContainText('Reduza 0,5');
  await expect(row.locator('[data-tb-food-add]')).toBeDisabled();
  await expect(row.locator('[data-tb-food-balance]:visible')).toHaveCount(0);
  await portions.first().fill('0,3');await portions.nth(1).fill('0.2');
  await expect(amount.nth(0)).toContainText('15 g');await expect(amount.nth(1)).toHaveText('28 g');
  await save.click();await page.reload();
  await expect(amount.nth(1)).toHaveText('28 g');
  expect(await page.evaluate(()=>window.errors)).toEqual([]);
});

test('saldo vai só para o alimento escolhido e a remoção mantém as outras porções',async({page})=>{
  await page.goto('/food');
  const row=page.locator('[data-tb-food-row]').filter({has:page.getByLabel('Alimento 1 para 1 porção de proteína')});
  const foods=row.locator('select'),portions=row.locator('[data-tb-food-portions]'),add=row.locator('[data-tb-food-add]');
  const balance=row.locator('[data-tb-food-balance]'),total=row.locator('[data-tb-food-distribution]'),save=row.locator('[data-tb-food-save]');
  const values=()=>portions.evaluateAll(nodes=>nodes.map(node=>Number(node.value.replace(',','.'))));
  await foods.first().selectOption({index:1});
  await expect(add).toContainText('dividir ao meio');
  await add.click();await foods.nth(1).selectOption({index:2});
  await expect(add).toContainText('dividir o alimento 1');
  await add.click();await foods.nth(2).selectOption({index:3});
  await portions.nth(0).fill('0,1');await portions.nth(1).fill('0.2');await portions.nth(2).fill('0,333');
  await expect(total).toContainText('Saldo: 0,367');
  await expect(save).toBeDisabled();
  await page.reload();
  await expect(balance.nth(2)).toHaveAccessibleName(/Usar saldo de 0,367 no alimento 3/);
  await balance.nth(2).click();
  expect(await values()).toEqual([0.1,0.2,0.7]);
  await expect(total).toContainText('Distribuição completa · 1 de 1 porção');
  await expect(save).toBeEnabled();
  await row.locator('[data-tb-food-remove="0"]').click();
  expect(await values()).toEqual([0.2,0.7]);
  await expect(total).toContainText('Saldo: 0,1');
  await expect(save).toBeDisabled();
  await balance.first().click();
  expect(await values()).toEqual([0.3,0.7]);
  await save.click();await page.reload();
  await expect(foods).toHaveCount(2);expect(await values()).toEqual([0.3,0.7]);
  await expect(row.locator('[data-tb-food-balance]:visible')).toHaveCount(0);
  expect(await page.evaluate(()=>window.errors)).toEqual([]);
});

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
