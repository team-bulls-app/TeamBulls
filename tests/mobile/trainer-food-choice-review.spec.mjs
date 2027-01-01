import {test,expect} from '@playwright/test';

test('trainer can update synced food choices and still see them after a network error',async({page})=>{
  await page.goto('/trainer-food-review');
  await page.getByRole('button',{name:'Abrir dieta de teste'}).tap();
  const panel=page.locator('#trainer-food-choice-review');
  const refresh=panel.locator('[data-tb-food-review-refresh]');
  const status=panel.getByRole('status');
  const results=panel.locator('[data-tb-food-review-results]');
  await expect(status).toContainText('Ainda não há escolhas sincronizadas');

  await page.evaluate(()=>{trainerFoodFixture.foodId='chicken';trainerFoodFixture.mode='hold';});
  await refresh.tap();
  await expect(refresh).toHaveText('Atualizando…');
  await expect(refresh).toBeDisabled();
  await page.evaluate(()=>{void TeamBullsTrainerFoodChoiceReview.refresh(true);});
  expect(await page.evaluate(()=>trainerFoodFixture.queries.length)).toBe(2);
  await page.evaluate(()=>{trainerFoodFixture.mode='ready';trainerFoodFixture.release();});
  await expect(status).toContainText('Escolhas atualizadas');
  await expect(results).toContainText('Frango grelhado · 1 porção');
  await expect(refresh).toBeEnabled();

  await page.evaluate(()=>{trainerFoodFixture.mode='fail';});
  await refresh.tap();
  await expect(status).toContainText('Não foi possível atualizar');
  await expect(results).toContainText('Frango grelhado · 1 porção');

  await page.evaluate(()=>{trainerFoodFixture.foodId='fish';trainerFoodFixture.mode='ready';});
  await refresh.tap();
  await expect(status).toContainText('Escolhas atualizadas');
  await expect(results).toContainText('Peixe grelhado · 1 porção');
  await expect(results).not.toContainText('Frango grelhado');
  expect(await page.evaluate(()=>trainerFoodFixture.queries)).toEqual(Array(4).fill({
    name:'mealCompletions',
    filters:[['studentUid','==','student-test'],['recordType','==','food_choice'],['dietId','==','diet-test']],
    limit:500,
    source:'server'
  }));
  await page.evaluate(()=>{
    const original=trainerFoodFixture.snapshot.bind(trainerFoodFixture);
    trainerFoodFixture.snapshot=()=>({docs:[],metadata:{hasPendingWrites:true}});
    trainerFoodFixture.restore=()=>{trainerFoodFixture.snapshot=original;};
  });
  await refresh.tap();
  await expect(status).toContainText('últimas escolhas confirmadas');
  await expect(results).toContainText('Peixe grelhado');
  await page.evaluate(()=>{trainerFoodFixture.restore();trainerFoodFixture.mode='hold';});
  await refresh.tap();
  await expect(refresh).toBeDisabled();
  await page.evaluate(()=>{AUTH_STATE_REVISION++;trainerFoodFixture.release();});
  await expect(results).toBeEmpty();
  await expect(refresh).toBeEnabled();
  await page.evaluate(()=>{trainerFoodFixture.mode='ready';});
  await refresh.tap();
  await expect(results).toContainText('Peixe grelhado');
  await page.evaluate(()=>{
    auth.currentUser=null;
    dispatchEvent(new Event('team-bulls-runtime-state'));
  });
  await expect(panel).toBeHidden();
  await expect(results).toBeEmpty();
  expect(await page.evaluate(()=>trainerFoodFixture.errors)).toEqual([]);
});
