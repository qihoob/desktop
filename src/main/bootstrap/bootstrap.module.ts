import { Module } from '@nestjs/common';
import { PythonBootstrapService } from './python-bootstrap.service';

@Module({ providers: [PythonBootstrapService], exports: [PythonBootstrapService] })
export class BootstrapModule {}
