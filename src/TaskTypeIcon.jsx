import React from 'react';
import {Mail,RotateCw,Users} from 'lucide-react';
import './task-type-icon.css';

const icons={'Встреча':Users,'Письмо':Mail};
export default function TaskTypeIcon({type,size=15}){
  const Icon=icons[type]||RotateCw;
  return <Icon className="task-type-icon" size={size} strokeWidth={2.6} aria-hidden="true"/>;
}
