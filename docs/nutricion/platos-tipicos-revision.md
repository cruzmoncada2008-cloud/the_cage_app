# Platos tÃ­picos: valores para revisar

**Estado: pendiente de tu revisiÃ³n.** Nada de esto estÃ¡ cargado en la app todavÃ­a.

La tabla del INCAP trae ingredientes, no platos nicas. Estos valores los calculÃ© a partir de una **receta supuesta** para cada plato, usando los ingredientes del INCAP que ya estÃ¡n en `services/api/data/foods_ca.csv`. Los nÃºmeros dependen de la receta, asÃ­ que revisa sobre todo:

- **Las cantidades de cada ingrediente.** Por ejemplo, cuÃ¡nto aceite lleva el gallo pinto en tu casa.
- **El peso final cocido.** Es el que mÃ¡s mueve el resultado: el arroz absorbe agua, lo frito pierde agua y la sopa es casi todo caldo.
- **Las porciones** que la gente de verdad sirve.

Los valores van por 100 g del plato ya hecho. Cada receta es una lista de ingrediente y gramos; "agua" no aporta nada pero cuenta en el peso. "Arroz blanco cocido" sale primero porque el INCAP solo trae arroz crudo, y lo usan el gallo pinto, el arroz a la valenciana y la enchilada.

Cuando apruebes (o corrijas) esta tabla, se carga en la app como alimentos del gym (`custom`). DespuÃ©s cualquier coach puede corregirlos desde la app.

| Plato | Receta supuesta (g) | Peso final (g) | kcal | Proteína | Carbos | Grasa | Porciones |
|---|---|---|---|---|---|---|---|
| Arroz blanco cocido | arroz blanco, crudo 185, aceite vegetal 10, cebolla 20, chiltoma 15, agua 420 | 555 | 138.1 | 2.3 | 26.9 | 2 | 1 taza=160; 1 cucharón=100 |
| Gallo pinto | arroz blanco cocido 300, frijol rojo cocido 200, aceite vegetal 15, cebolla 40, chiltoma 20 | 560 | 146.9 | 4.5 | 23.4 | 3.9 | 1 taza=170; 1 cucharón=120 |
| Nacatamal | masa de maíz blanco 250, cerdo magro cocido 100, aceite vegetal 30, arroz blanco, crudo 15, papa cocida sin cáscara 50, tomate 30, cebolla 20, chiltoma 15, agua 30 | 540 | 180.5 | 7.4 | 19.5 | 8.3 | 1 nacatamal=540; 1/2 nacatamal=270 |
| Vigorón | yuca 200, chicharrón 50, repollo, crudo 70, tomate 20, cebolla 10 | 350 | 193 | 4.1 | 25.8 | 8.2 | 1 plato=350 |
| Indio viejo | masa de maíz blanco 150, carne de res semimagra, cocida 150, cebolla 50, chiltoma 30, tomate 50, aceite vegetal 15, agua 300 | 600 | 133.1 | 7.7 | 9.4 | 7.2 | 1 plato=300; 1 taza=240 |
| Quesillo | tortilla de maíz blanco 30, queso mozarela 70, crema rala 30, cebolla 15 | 145 | 232 | 12.5 | 12.1 | 15 | 1 quesillo=145 |
| Baho | plátano verde 150, plátano maduro 100, yuca 150, carne de res semimagra, cocida 150, repollo, crudo 50 | 600 | 161.3 | 7.6 | 24.1 | 4.4 | 1 plato=450 |
| Sopa de mondongo | mondongo, crudo 150, yuca 100, papa cocida sin cáscara 50, plátano verde 50, ayote maduro 50, chayote, crudo 50, elote blanco 50, cebolla 20, chiltoma 10, agua 500 | 900 | 55.8 | 2.9 | 10 | 0.6 | 1 plato hondo=450 |
| Tajadas de plátano verde fritas | plátano verde 150, aceite vegetal 20 | 140 | 267.7 | 1.3 | 37.8 | 14.4 | 1 porción=100; 1 tajada=10 |
| Maduro frito | plátano maduro 200, aceite vegetal 15 | 180 | 209.2 | 1.4 | 35.4 | 8.7 | 1 porción=90; 1 plátano=180 |
| Tajadas con queso | tajadas de plátano verde fritas 140, queso seco 50 | 190 | 314.1 | 8.3 | 28.8 | 19.9 | 1 plato=190 |
| Arroz a la valenciana | arroz blanco cocido 300, pollo sin piel, cocido 100, salchicha tipo viena 30, chiltoma 20, zanahoria, cruda 30, aceite vegetal 10 | 490 | 156.1 | 7.7 | 17.4 | 5.8 | 1 taza=180; 1 plato=300 |
| Tamal pisque | masa de maíz blanco 200, aceite vegetal 15, agua 15 | 230 | 191.6 | 3 | 27.7 | 8.2 | 1 tamal=115 |
| Rosquillas | masa de maíz blanco 200, queso seco 100, mantequilla 30, huevo entero 50, azúcar blanca 10 | 300 | 359.7 | 13.8 | 25.9 | 22.8 | 1 rosquilla=15 |
| Atol de elote | elote blanco 200, leche entera 250, azúcar blanca 40 | 490 | 108.5 | 2.9 | 20.1 | 1.9 | 1 taza=240 |
| Pinolillo con leche | pinolillo (polvo) 25, leche entera 240, azúcar blanca 12 | 277 | 104.7 | 3.7 | 14.3 | 3.9 | 1 vaso=277 |
| Pinolillo con agua | pinolillo (polvo) 25, agua 240, azúcar blanca 12 | 277 | 52.7 | 0.9 | 10.4 | 1.1 | 1 vaso=277 |
| Chicha de maíz | maíz blanco cocido 100, azúcar blanca 50, agua 400 | 550 | 61.8 | 0.5 | 15 | 0.2 | 1 vaso=240 |
| Sopa de frijoles | frijol rojo cocido 200, huevo entero 50, cebolla 20, aceite vegetal 5, agua 300 | 575 | 66.2 | 4.2 | 8.3 | 1.9 | 1 plato hondo=400 |
| Huevos revueltos con tomate y cebolla | huevo entero 100, tomate 50, cebolla 20, chiltoma 20, aceite vegetal 10 | 180 | 143.8 | 7.5 | 3.3 | 11.2 | 2 huevos=180 |
| Enchilada nica | tortilla de maíz blanco 60, arroz blanco cocido 40, carne de res semimagra, cocida 40, huevo entero 25, aceite vegetal 15 | 175 | 258.6 | 10.2 | 21.7 | 14.6 | 1 enchilada=175 |
| Curtido de repollo | repollo, crudo 100, zanahoria, cruda 20, cebolla 20, agua 30 | 170 | 24.2 | 1 | 5.4 | 0.1 | 1/2 taza=60 |
