import { Routes } from '@angular/router';
import { Home } from './home';
import { ParticipantPage } from './participant';

export const routes: Routes = [
  { path: '', component: Home, title: 'Дисципліна · Звички — учасники' },
  { path: 'p/:id', component: ParticipantPage, title: 'Дисципліна · Звички — учасник' },
  { path: '**', redirectTo: '' },
];
